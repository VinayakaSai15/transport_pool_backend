const router = require("express").Router();
const { getSession } = require("../config/neo4j");
const authMiddleware = require("../middleware/auth");

/* GET /api/pools — list all active pools */
router.get("/", authMiddleware, async (req, res) => {
  const { source, time, transport } = req.query;
  const session = getSession();
  try {
    const now = Date.now().toString();

    let query = `
      MATCH (u:User)-[:CREATED]->(p:Pool)
      WHERE p.expiry > $now
      OPTIONAL MATCH (j:User)-[:JOINED]->(p)
      WITH p, u, collect(DISTINCT j.email) + u.email AS allParticipants
    `;

    const params = { now };

    if (source) { query += ` AND toLower(p.source) CONTAINS toLower($source)`; params.source = source; }
    if (time)   { query += ` AND p.time = $time`; params.time = time; }
    if (transport) { query += ` AND p.transport = $transport`; params.transport = transport; }

    query += `
      RETURN p, u.email AS creator, allParticipants
      ORDER BY p.createdAt DESC
    `;

    // fix: WHERE can't come after WITH without MATCH — rebuild properly
    const safeQuery = `
      MATCH (u:User)-[:CREATED]->(p:Pool)
      WHERE p.expiry > $now
      ${source ? "AND toLower(p.source) CONTAINS toLower($source)" : ""}
      ${time ? "AND p.time = $time" : ""}
      ${transport ? "AND p.transport = $transport" : ""}
      OPTIONAL MATCH (j:User)-[:JOINED]->(p)
      WITH p, u, collect(DISTINCT j.email) AS joinedEmails
      RETURN p, u.email AS creator, joinedEmails
      ORDER BY p.createdAt DESC
    `;

    const result = await session.run(safeQuery, params);

    const pools = result.records.map(r => {
      const p = r.get("p").properties;
      const creator = r.get("creator");
      const joined = r.get("joinedEmails");
      return {
        ...p,
        id: p.id,
        seats: parseInt(p.seats),
        maleCount: parseInt(p.maleCount),
        femaleCount: parseInt(p.femaleCount),
        expiry: parseInt(p.expiry),
        createdAt: parseInt(p.createdAt),
        creator,
        participants: [creator, ...joined.filter(e => e !== creator)],
        seatsLeft: parseInt(p.seats) - (joined.length + 1)
      };
    });

    res.json(pools);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

/* POST /api/pools — create pool */
router.post("/", authMiddleware, async (req, res) => {
  const { source, destination, time, seats, maleCount, femaleCount, transport, expiry } = req.body;

  if (!source || !destination || !time || !seats || !transport)
    return res.status(400).json({ error: "Missing required fields" });

  const expiryTime = expiry
    ? new Date(expiry).getTime()
    : Date.now() + 48 * 60 * 60 * 1000;

  if (expiryTime <= Date.now())
    return res.status(400).json({ error: "Expiry must be in the future" });

  const session = getSession();
  try {
    const poolId = Date.now().toString();
    await session.run(
      `MATCH (u:User {email: $email})
       CREATE (u)-[:CREATED]->(p:Pool {
         id: $id,
         source: $source,
         destination: $destination,
         time: $time,
         seats: $seats,
         maleCount: $maleCount,
         femaleCount: $femaleCount,
         transport: $transport,
         expiry: $expiry,
         createdAt: $createdAt
       })`,
      {
        email: req.user.email,
        id: poolId,
        source, destination, time,
        seats: seats.toString(),
        maleCount: (maleCount || 0).toString(),
        femaleCount: (femaleCount || 0).toString(),
        transport,
        expiry: expiryTime.toString(),
        createdAt: Date.now().toString()
      }
    );

    res.status(201).json({ message: "Pool created", poolId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

/* POST /api/pools/:id/join */
router.post("/:id/join", authMiddleware, async (req, res) => {
  const session = getSession();
  try {
    const { id } = req.params;
    const now = Date.now().toString();

    const poolRes = await session.run(
      "MATCH (u:User)-[:CREATED]->(p:Pool {id: $id}) WHERE p.expiry > $now RETURN p, u.email AS creator",
      { id, now }
    );

    if (poolRes.records.length === 0)
      return res.status(404).json({ error: "Pool not found or expired" });

    const pool = poolRes.records[0].get("p").properties;
    const creator = poolRes.records[0].get("creator");

    // count participants
    const countRes = await session.run(
      "MATCH (j:User)-[:JOINED]->(p:Pool {id: $id}) RETURN count(j) AS cnt",
      { id }
    );
    const joinedCount = countRes.records[0].get("cnt").toNumber();
    const totalParticipants = joinedCount + 1; // +1 for creator
    const seats = parseInt(pool.seats);

    if (totalParticipants >= seats)
      return res.status(400).json({ error: "Pool is full" });

    if (req.user.email === creator)
      return res.status(400).json({ error: "You created this pool" });

    // Merge avoids duplicates
    await session.run(
      `MATCH (u:User {email: $email}), (p:Pool {id: $id})
       MERGE (u)-[:JOINED]->(p)`,
      { email: req.user.email, id }
    );

    res.json({ message: "Joined pool", poolId: id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

/* POST /api/pools/:id/leave */
router.post("/:id/leave", authMiddleware, async (req, res) => {
  const session = getSession();
  try {
    const creatorCheck = await session.run(
      "MATCH (u:User {email: $email})-[:CREATED]->(p:Pool {id: $id}) RETURN p",
      { email: req.user.email, id: req.params.id }
    );

    if (creatorCheck.records.length > 0)
      return res.status(400).json({ error: "Creator can't leave. Delete pool instead." });

    await session.run(
      "MATCH (u:User {email: $email})-[r:JOINED]->(p:Pool {id: $id}) DELETE r",
      { email: req.user.email, id: req.params.id }
    );

    res.json({ message: "Left pool" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

/* DELETE /api/pools/:id — creator only */
router.delete("/:id", authMiddleware, async (req, res) => {
  const session = getSession();
  try {
    const check = await session.run(
      "MATCH (u:User {email: $email})-[:CREATED]->(p:Pool {id: $id}) RETURN p",
      { email: req.user.email, id: req.params.id }
    );

    if (check.records.length === 0)
      return res.status(403).json({ error: "Not authorized or pool not found" });

    // Delete pool, all relationships, and messages
    await session.run(
      `MATCH (p:Pool {id: $id})
       OPTIONAL MATCH (p)<-[r]-()
       OPTIONAL MATCH (p)-[:HAS_MESSAGE]->(m:Message)
       DETACH DELETE p, m`,
      { id: req.params.id }
    );

    res.json({ message: "Pool deleted" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

module.exports = router;