import jwt from "jsonwebtoken";
import { Server } from "socket.io";

/**
 * Attach Socket.IO to the HTTP server with JWT authentication.
 * Authenticated clients join `user:<userId>` for targeted real-time notifications.
 */
export function attachSocketServer(server, allowedOrigins) {
  const io = new Server(server, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  io.use((socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization || "";
      const token =
        socket.handshake.auth?.token ||
        (authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "");

      if (!token) {
        return next(new Error("Authentication token required."));
      }
      if (!process.env.JWT_SECRET) {
        return next(new Error("JWT_SECRET is not configured."));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.id;
      return next();
    } catch {
      return next(new Error("Invalid or expired socket token."));
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.userId}`);
  });

  return io;
}
