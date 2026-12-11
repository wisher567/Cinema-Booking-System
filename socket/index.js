const { Server } = require("socket.io");

const PORT = process.env.PORT || 5001;

const io = new Server(PORT, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:5173",
  },
});

io.httpServer.on("listening", () => {
  console.log(`Socket.IO server running on port ${PORT}`);
});

io.httpServer.on("error", (err) => {
  console.error("Failed to start Socket.IO server:", err.message);
  process.exit(1);
});

io.on("connection", (socket) => {
  console.log(`Client connected: ${socket.id}`);

  socket.on("disconnect", () => {
    console.log(`Client disconnected: ${socket.id}`);
  });
});
