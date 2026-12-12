# Cinema Booking System — API & WebSocket Contract

## 1. Overview & Conventions

- **Base URL:** `/api` (Express REST API, default port `5000`)
- **Socket.IO Server:** Separate WebSocket server (default port `5001`)
- **Data Format:** All REST requests and responses use JSON (`Content-Type: application/json`).
- **Authentication:** JWT sent in the `Authorization` header as `Bearer <token>`.
  - Token payload: `{ "id": "<userId>", "role": "customer" | "admin" }`
  - Token expiry: `2h`, signed with `JWT_SECRET`.
- **Roles:**
  - `none`: Public endpoint (no token required).
  - `user`: Any authenticated user (`customer` or `admin`).
  - `admin`: Authenticated user with `role === "admin"`.
- **Standard Error Format:**
  ```json
  { "message": "Human-readable error description" }
  ```
  - On `409` seat conflict during booking creation, the response also includes `takenSeats`:
    ```json
    { "message": "One or more seats are already booked", "takenSeats": ["F7"] }
    ```

### Agreed Data Entities

| Entity | Fields | Notes |
| --- | --- | --- |
| **User** | `_id`, `name`, `email` (unique, lowercase), `passwordHash`, `role` (`customer` \| `admin`), `createdAt`, `updatedAt` | `passwordHash` is **never** returned in JSON responses. |
| **Movie** | `_id`, `title` (1–120 chars), `description` (max 1000), `genres[]` (min 1), `durationMins` (30–300), `ageRating` (`U` \| `PG` \| `12A` \| `15` \| `18`), `posterUrl` (optional URL), `releaseDate`, `createdAt`, `updatedAt` | — |
| **Showtime** | `_id`, `movie` (ref `Movie`), `hall` (`Hall 1` \| `Hall 2` \| `Hall 3`), `startTime` (future Date on create), `price` (`> 0`), `rows` (1–15, default 8), `seatsPerRow` (1–20, default 12), `createdAt`, `updatedAt` | `endTime = startTime + movie.durationMins + 15 min` cleaning buffer (used for hall clash checks). |
| **Booking** | `_id`, `user` (ref `User`), `showtime` (ref `Showtime`), `seats[]` (1–8 seat labels e.g. `"F7"`), `totalPrice`, `status` (`confirmed` \| `cancelled`, default `confirmed`), `createdAt`, `updatedAt` | `user` is always taken from `req.user`; `totalPrice` is always `seats.length * showtime.price` calculated on the server. |

---

## 2. Health Check

| Method | Path | Auth | Request Body / Query | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/health` | `none` | — | `200`: `{ "status": "ok" }` | — |

---

## 3. REST API Endpoints

### 3.1 Auth (`/api/auth`)

| Method | Path | Auth | Request Body / Query | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | `none` | Body: `{ "name": string, "email": string, "password": string }` | `201`: `{ "token": string, "user": { "_id", "name", "email", "role", "createdAt", "updatedAt" } }` | `400`: Invalid/missing fields or invalid email format<br>`409`: Email already registered |
| `POST` | `/api/auth/login` | `none` | Body: `{ "email": string, "password": string }` | `200`: `{ "token": string, "user": { "_id", "name", "email", "role", "createdAt", "updatedAt" } }` | `400`: Missing email or password<br>`401`: Invalid email or password (same message for wrong email and wrong password) |
| `GET` | `/api/auth/me` | `user` | — | `200`: `{ "user": { "_id", "name", "email", "role", "createdAt", "updatedAt" } }` | `401`: Missing, expired, or invalid JWT<br>`404`: User no longer exists |

### 3.2 Users (`/api/users`)

| Method | Path | Auth | Request Body / Query | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/users` | `admin` | — | `200`: `User[]` (without `passwordHash`) | `401`: Missing/invalid JWT<br>`403`: Not an admin |
| `GET` | `/api/users/:id` | `user` (self) or `admin` | — | `200`: `User` (without `passwordHash`) | `400`: Invalid ObjectId format<br>`401`: Missing/invalid JWT<br>`403`: Not the same user and not admin<br>`404`: User not found |
| `PUT` | `/api/users/:id` | `user` (self) or `admin` | Body (customer self): `{ "name"?: string, "password"?: string }`<br>Body (admin): `{ "name"?: string, "role"?: "customer" \| "admin" }` | `200`: Updated `User` (new password re-hashed with bcrypt before saving; `passwordHash` omitted) | `400`: Invalid ObjectId or validation error<br>`401`: Missing/invalid JWT<br>`403`: Not allowed (wrong user, or customer attempting to change `role`)<br>`404`: User not found |
| `DELETE` | `/api/users/:id` | `admin` | — | `200`: `{ "message": "User deleted" }` | `400`: Invalid ObjectId format<br>`401`: Missing/invalid JWT<br>`403`: Not an admin<br>`404`: User not found |

### 3.3 Movies (`/api/movies`)

| Method | Path | Auth | Request Body / Query | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/movies` | `none` | Query: `?search=<title>` (trimmed, regex-escaped, case-insensitive), `?genre=<genre>` | `200`: `Movie[]` | `400`: Invalid query parameters (if any) |
| `GET` | `/api/movies/:id` | `none` | — | `200`: `Movie` | `400`: Invalid ObjectId format<br>`404`: Movie not found |
| `POST` | `/api/movies` | `admin` | Body: `{ "title", "description"?, "genres": string[], "durationMins": number, "ageRating", "posterUrl"?, "releaseDate"? }` | `201`: Created `Movie` (emits `movie:changed` `{ action: "created", movie }`) | `400`: Validation error<br>`401`: Missing/invalid JWT<br>`403`: Not an admin |
| `PUT` | `/api/movies/:id` | `admin` | Body: partial or full `Movie` fields | `200`: Updated `Movie` (emits `movie:changed` `{ action: "updated", movie }`) | `400`: Invalid ObjectId or validation error<br>`401`: Missing/invalid JWT<br>`403`: Not an admin<br>`404`: Movie not found |
| `DELETE` | `/api/movies/:id` | `admin` | — | `200`: `{ "message": "Movie deleted" }` (emits `movie:changed` `{ action: "deleted", movie }`) | `400`: Invalid ObjectId format<br>`401`: Missing/invalid JWT<br>`403`: Not an admin<br>`404`: Movie not found<br>`409`: Movie has future showtimes and cannot be deleted |

### 3.4 Showtimes (`/api/showtimes`)

| Method | Path | Auth | Request Body / Query | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/showtimes` | `none` | Query: `?movie=<movieId>&date=YYYY-MM-DD` | `200`: `Showtime[]` (with movie info populated) | `400`: Invalid `movie` ObjectId or invalid `date` format |
| `GET` | `/api/showtimes/:id` | `none` | — | `200`: `Showtime` with populated `movie` (`title`, `durationMins`) and `bookedSeats: string[]` (all seats in `confirmed` bookings for this showtime) | `400`: Invalid ObjectId format<br>`404`: Showtime not found |
| `POST` | `/api/showtimes` | `admin` | Body: `{ "movie": movieId, "hall": "Hall 1" \| "Hall 2" \| "Hall 3", "startTime": ISO8601, "price": number, "rows"?: number, "seatsPerRow"?: number }` | `201`: Created `Showtime` (emits `showtime:changed` `{ action: "created", showtime }`) | `400`: Validation error (e.g., `startTime` in the past, invalid hall/price/dimensions)<br>`401`: Missing/invalid JWT<br>`403`: Not an admin<br>`404`: Referenced `movie` not found<br>`409`: Overlaps another showtime in the same hall (including 15-min cleaning time) |
| `PUT` | `/api/showtimes/:id` | `admin` | Body: partial or full `Showtime` fields | `200`: Updated `Showtime` (emits `showtime:changed` `{ action: "updated", showtime }`) | `400`: Invalid ObjectId or validation error<br>`401`: Missing/invalid JWT<br>`403`: Not an admin<br>`404`: Showtime (or referenced `movie`) not found<br>`409`: Overlaps another showtime in the same hall |
| `DELETE` | `/api/showtimes/:id` | `admin` | — | `200`: `{ "message": "Showtime deleted" }` (emits `showtime:changed` `{ action: "deleted", showtime }`) | `400`: Invalid ObjectId format<br>`401`: Missing/invalid JWT<br>`403`: Not an admin<br>`404`: Showtime not found<br>`409`: Showtime has confirmed bookings and cannot be deleted |

### 3.5 Bookings (`/api/bookings`)

| Method | Path | Auth | Request Body / Query | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/bookings` | `user` | Body: `{ "showtime": showtimeId, "seats": string[] }` (1–8 labels e.g. `["F7", "F8"]`) | `201`: Created `Booking` with server-computed `totalPrice` and `user = req.user.id` (emits `seats:booked` `{ showtimeId, seats }`) | `400`: Validation error (empty/duplicate/`>8` seats, seat outside layout, or showtime already started)<br>`401`: Missing/invalid JWT<br>`404`: Showtime not found<br>`409`: Seat(s) already in a confirmed booking (`{ "message": "...", "takenSeats": string[] }`) |
| `GET` | `/api/bookings/mine` | `user` | — | `200`: `Booking[]` belonging to `req.user.id` | `401`: Missing/invalid JWT |
| `GET` | `/api/bookings` | `admin` | Query: `?showtime=<showtimeId>` (optional filter) | `200`: `Booking[]` | `400`: Invalid `showtime` ObjectId<br>`401`: Missing/invalid JWT<br>`403`: Not an admin |
| `GET` | `/api/bookings/:id` | `user` (owner) or `admin` | — | `200`: `Booking` | `400`: Invalid ObjectId format<br>`401`: Missing/invalid JWT<br>`403`: Not the booking owner and not admin<br>`404`: Booking not found |
| `PUT` | `/api/bookings/:id/cancel` | `user` (owner) or `admin` | Body: none required | `200`: Cancelled `Booking` (`status: "cancelled"`) (emits `seats:released` `{ showtimeId, seats }`) | `400`: Invalid ObjectId, or showtime has already started<br>`401`: Missing/invalid JWT<br>`403`: Not the booking owner and not admin<br>`404`: Booking not found<br>`409`: Booking is already cancelled |
| `DELETE` | `/api/bookings/:id` | `admin` | — | `200`: `{ "message": "Booking deleted" }` | `400`: Invalid ObjectId format<br>`401`: Missing/invalid JWT<br>`403`: Not an admin<br>`404`: Booking not found |

---

## 4. Socket.IO Events (Real-Time Seat Locking & Live Updates)

### Connection & Room Rules

- **Authentication:** Clients pass their JWT in the Socket.IO handshake: `io(SOCKET_URL, { auth: { token } })`. Connections without a valid JWT (verified with `JWT_SECRET`) are rejected.
- **Rooms:** Clients join room `showtime:<showtimeId>` for a specific showtime's seat map.
- **Seat Locks:** Held in memory on the socket server for **5 minutes** (`300,000 ms`). Maximum **8 active locks per user per showtime**. When a lock expires or a socket disconnects, its locks are released and `seat:unlocked` is broadcast to the room.

### Socket Event Table

| Event | Direction | Target / Room | Payload | Notes |
| --- | --- | --- | --- | --- |
| `showtime:join` | `client -> server` | Sender socket joins `showtime:<showtimeId>` | `{ "showtimeId": string }` | Server joins socket to room and replies (via ack/emit) with current locks: `{ "locks": [{ "seat": string, "userId": string, "expiresAt": number }] }`. |
| `showtime:leave` | `client -> server` | Sender socket leaves `showtime:<showtimeId>` | `{ "showtimeId": string }` | Leaves the showtime room. |
| `seat:select` | `client -> server` | Sender -> Server | `{ "showtimeId": string, "seat": string }` | Attempts a 5-minute lock for `socket.userId` (max 8 per user per showtime). |
| `seat:release` | `client -> server` | Sender -> Server | `{ "showtimeId": string, "seat": string }` | Releases lock only if `socket.userId` is the lock owner. |
| `seat:locked` | `server -> client` | Room `showtime:<showtimeId>` | `{ "showtimeId": string, "seat": string, "userId": string, "expiresAt": number }` | Broadcast when `seat:select` succeeds. |
| `seat:unlocked` | `server -> client` | Room `showtime:<showtimeId>` | `{ "showtimeId": string, "seat": string }` | Broadcast on `seat:release`, 5-minute lock expiry, or owner disconnect. |
| `seat:lockFailed` | `server -> client` | Sender socket only | `{ "showtimeId": string, "seat": string, "reason": string }` | Sent when seat is already locked by another user or user reached the 8-lock limit. |
| `seats:booked` | `server -> client` | Room `showtime:<showtimeId>` | `{ "showtimeId": string, "seats": string[] }` | Triggered by API via `/internal/events` after `POST /api/bookings`; removes temporary locks for those seats and broadcasts. |
| `seats:released` | `server -> client` | Room `showtime:<showtimeId>` | `{ "showtimeId": string, "seats": string[] }` | Triggered by API via `/internal/events` after `PUT /api/bookings/:id/cancel`. |
| `movie:changed` | `server -> client` | All connected clients | `{ "action": "created" \| "updated" \| "deleted", "movie": object }` | Triggered by API via `/internal/events` after movie create/update/delete. |
| `showtime:changed` | `server -> client` | All connected clients | `{ "action": "created" \| "updated" \| "deleted", "showtime": object }` | Triggered by API via `/internal/events` after showtime create/update/delete. |

---

## 5. Internal Socket Notification Endpoint (API -> Socket Server)

Used internally by `api/src/utils/notify.js` to tell the Socket.IO server about database changes. Never exposed to end-user browsers.

| Method | Path | Auth | Request Body | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/internal/events` | Header `x-internal-key: <INTERNAL_KEY>` | `{ "event": "seats:booked" \| "seats:released" \| "movie:changed" \| "showtime:changed", "data": object }` | `200`: `{ "ok": true }` | `400`: Invalid event or payload<br>`401` / `403`: Missing or invalid `x-internal-key` |
