require("dotenv").config();
const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
	cors: { origin: "*", methods: ["GET", "POST"] }
});

/* ── Middleware ── */
app.use(cors());
app.use(express.json());

// Attach io to every request so routes can emit
app.use((req, res, next) => { req.io = io; next(); });

/* ── Routes ── */
app.use("/api/auth", require("./routes/auth"));
app.use("/api/pools", require("./routes/pools"));
app.use("/api/pools", require("./routes/messages"));

/* ── Health check ── */
app.get("/", (req, res) => res.status(200).json({ message: "API is healthy" }));

/* ── Socket.io ── */
io.use((socket, next) => {
	const token = socket.handshake.auth?.token;
	if (!token) return next(new Error("No token"));
	try {
		socket.user = jwt.verify(token, process.env.JWT_SECRET || "vitpool_secret");
		next();
	} catch {
		next(new Error("Invalid token"));
	}
});

io.on("connection", (socket) => {
	console.log(`🔌 ${socket.user.email} connected`);

	// Join a pool room
	socket.on("joinRoom", (poolId) => {
		socket.join(poolId);
		console.log(`${socket.user.email} joined room ${poolId}`);
	});

	socket.on("leaveRoom", (poolId) => {
		socket.leave(poolId);
	});

	socket.on("disconnect", () => {
		console.log(`❌ ${socket.user.email} disconnected`);
	});
});

/* ── Start ── */
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server Started..........`));