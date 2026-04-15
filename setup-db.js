// Run this once to set up Neo4j constraints and indexes
// node setup-db.js

require("dotenv").config();
const { driver } = require("./config/neo4j");

async function setup() {
	const session = driver.session();
	try {
		await session.run("CREATE CONSTRAINT user_email IF NOT EXISTS FOR (u:User) REQUIRE u.email IS UNIQUE");
		await session.run("CREATE CONSTRAINT pool_id IF NOT EXISTS FOR (p:Pool) REQUIRE p.id IS UNIQUE");
		await session.run("CREATE INDEX pool_expiry IF NOT EXISTS FOR (p:Pool) ON (p.expiry)");
		console.log("✅ Neo4j constraints and indexes created");
	} catch (err) {
		console.error("Setup error:", err.message);
	} finally {
		await session.close();
		await driver.close();
	}
}

setup();