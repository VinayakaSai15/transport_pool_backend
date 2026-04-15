const router = require("express").Router();
const { getSession } = require("../config/neo4j");
const authMiddleware = require("../middleware/auth");

/* Helper: check user is participant */
async function isParticipant(session, poolId, email) {
  const r = await session.run(
    `MATCH (p:Pool {id: $poolId})
     OPTIONAL MATCH (u:User {email: $email})-[:CREATED]->(p)
     OPTIONAL MATCH (u2:User {email: $email})-[:JOINED]->(p)
     RETURN u IS NOT NULL OR u2 IS NOT NULL AS isMember`,
    { poolId, email }
  );
  return r.records[0]?.get("isMember") || false;
}

/* GET /api/pools/:id/messages */
router.get("/:id/messages", authMiddleware, async (req, res) => {
  const session = getSession();
  try {
    const member = await isParticipant(session, req.params.id, req.user.email);
    if (!member) return res.status(403).json({ error: "Not a participant" });

    const result = await session.run(
      `MATCH (p:Pool {id: $id})-[:HAS_MESSAGE]->(m:Message)
       RETURN m ORDER BY m.createdAt ASC`,
      { id: req.params.id }
    );

    const messages = result.records.map(r => {
      const m = r.get("m").properties;
      return { sender: m.sender, text: m.text, time: m.time, createdAt: parseInt(m.createdAt) };
    });

    res.json(messages);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

/* POST /api/pools/:id/messages */
router.post("/:id/messages", authMiddleware, async (req, res) => {
  const { text } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: "Message is empty" });

  const session = getSession();
  try {
    const now = Date.now();
    const poolCheck = await session.run(
      "MATCH (p:Pool {id: $id}) WHERE p.expiry > $now RETURN p",
      { id: req.params.id, now: now.toString() }
    );
    if (poolCheck.records.length === 0)
      return res.status(404).json({ error: "Pool not found or expired" });

    const member = await isParticipant(session, req.params.id, req.user.email);
    if (!member) return res.status(403).json({ error: "Not a participant" });

    const msgId = now.toString() + Math.random().toString(36).slice(2, 6);
    const time = new Date().toLocaleTimeString();

    await session.run(
      `MATCH (p:Pool {id: $poolId})
       CREATE (m:Message {id: $msgId, sender: $sender, text: $text, time: $time, createdAt: $createdAt})
       CREATE (p)-[:HAS_MESSAGE]->(m)`,
      { poolId: req.params.id, msgId, sender: req.user.email, text: text.trim(), time, createdAt: now.toString() }
    );

    const msg = { sender: req.user.email, text: text.trim(), time, createdAt: now };

    // emit via socket if available
    if (req.io) {
      req.io.to(req.params.id).emit("newMessage", msg);
    }

    res.status(201).json(msg);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

/* DELETE /api/pools/:id/messages — creator only, clears all */
router.delete("/:id/messages", authMiddleware, async (req, res) => {
  const session = getSession();
  try {
    const creatorCheck = await session.run(
      "MATCH (u:User {email: $email})-[:CREATED]->(p:Pool {id: $id}) RETURN p",
      { email: req.user.email, id: req.params.id }
    );
    if (creatorCheck.records.length === 0)
      return res.status(403).json({ error: "Only creator can clear chat" });

    await session.run(
      "MATCH (p:Pool {id: $id})-[:HAS_MESSAGE]->(m:Message) DETACH DELETE m",
      { id: req.params.id }
    );

    if (req.io) req.io.to(req.params.id).emit("chatCleared");

    res.json({ message: "Chat cleared" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

module.exports = router;