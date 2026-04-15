const router = require("express").Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { getSession } = require("../config/neo4j");

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@vitapstudent\.ac\.in$/;
const JWT_SECRET = process.env.JWT_SECRET || "vitpool_secret";

/* POST /api/auth/register */
router.post("/register", async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password)
    return res.status(400).json({ error: "All fields required" });

  if (!EMAIL_REGEX.test(email))
    return res.status(400).json({ error: "Only @vitapstudent.ac.in emails allowed" });

  if (password.length < 6)
    return res.status(400).json({ error: "Password must be at least 6 chars" });

  const session = getSession();
  try {
    const exists = await session.run(
      "MATCH (u:User {email: $email}) RETURN u",
      { email }
    );
    if (exists.records.length > 0)
      return res.status(409).json({ error: "User already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);

    await session.run(
      "CREATE (u:User {name: $name, email: $email, password: $password, createdAt: $createdAt})",
      { name, email, password: hashedPassword, createdAt: Date.now().toString() }
    );

    res.status(201).json({ message: "Registration successful" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

/* POST /api/auth/login */
router.post("/login", async (req, res) => {
  const { email, password } = req.body;

  if (!EMAIL_REGEX.test(email))
    return res.status(400).json({ error: "Invalid email format" });

  const session = getSession();
  try {
    const result = await session.run(
      "MATCH (u:User {email: $email}) RETURN u",
      { email }
    );

    if (result.records.length === 0)
      return res.status(401).json({ error: "Invalid credentials" });

    const user = result.records[0].get("u").properties;
    const valid = await bcrypt.compare(password, user.password);

    if (!valid)
      return res.status(401).json({ error: "Invalid credentials" });

    const token = jwt.sign(
      { email: user.email, name: user.name },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({ token, user: { name: user.name, email: user.email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    await session.close();
  }
});

module.exports = router;