require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

if (require.main === module) {
  if (process.env.MONGO_URL) {
    mongoose
      .connect(process.env.MONGO_URL)
      .then(() => console.log("Connected to MongoDB"))
      .catch((err) => console.error("MongoDB connection error:", err.message));
  }

  app.listen(PORT, (err) => {
    if (err) {
      console.error("Failed to start API server:", err.message);
      process.exit(1);
    }
    console.log(`API server running on port ${PORT}`);
  });
}

module.exports = app;
