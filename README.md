# VITPool Backend

Node.js + Express + Neo4j + Socket.io backend for the VIT-AP carpooling app.

## Graph Model

```
(:User)-[:CREATED]->(:Pool)
(:User)-[:JOINED]->(:Pool)
(:Pool)-[:HAS_MESSAGE]->(:Message)
```

## Setup

```bash
cp .env.example .env        # fill in your Neo4j creds
node setup-db.js            # create constraints (run once)
node index.js               # start server
```

## API Reference

### Auth
| Method | Route | Body | Auth |
|--------|-------|------|------|
| POST | `/api/auth/register` | `{name, email, password}` | ❌ |
| POST | `/api/auth/login` | `{email, password}` | ❌ |

> Login returns `{ token, user }` — store token, send as `Authorization: Bearer <token>`

---

### Pools
| Method | Route | Notes |
|--------|-------|-------|
| GET | `/api/pools` | Query: `?source=&time=&transport=` |
| POST | `/api/pools` | `{source, destination, time, seats, maleCount, femaleCount, transport, expiry?}` |
| POST | `/api/pools/:id/join` | — |
| POST | `/api/pools/:id/leave` | — |
| DELETE | `/api/pools/:id` | Creator only |

---

### Messages
| Method | Route | Notes |
|--------|-------|-------|
| GET | `/api/pools/:id/messages` | Participants only |
| POST | `/api/pools/:id/messages` | `{text}` |
| DELETE | `/api/pools/:id/messages` | Creator only, clears all |

---

## Socket.io (Real-time Chat)

```js
const socket = io("http://localhost:3000", {
  auth: { token: "your_jwt_token" }
});

socket.emit("joinRoom", poolId);

socket.on("newMessage", (msg) => { /* {sender, text, time} */ });
socket.on("chatCleared", () => { /* clear UI */ });
```

Replace the `setInterval(loadMessages, 1000)` polling with these socket events.