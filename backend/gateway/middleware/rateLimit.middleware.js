import redis from "../../shared/redis/redis.js";

export const gatewayRateLimiter = async (req, res, next) => {
    try {
        const userId = req.user?.userId || req.user?._id;
        const keyId = userId ? String(userId) : (req.ip || "unknown");

        const agentType = (req.headers["x-agent-type"] || req.query.agent || "").toLowerCase();
        const isPdfPpt = agentType === "pdf" || agentType === "ppt";

        // Sensible limits: 60/min for general/chat, lower 15/min for PDF/PPT
        const limit = isPdfPpt ? 15 : 60;
        const key = isPdfPpt ? `gw:rate:pdfppt:${keyId}` : `gw:rate:general:${keyId}`;

        const count = await redis.incr(key);
        if (count === 1) {
            await redis.expire(key, 60);
        }

        const ttl = await redis.ttl(key);
        const retryAfter = ttl > 0 ? ttl : 60;

        if (count > limit) {
            console.log(`[429 RATE LIMIT] service: gateway, limiter: gatewayLimiter, userId: ${keyId}, Retry-After: ${retryAfter}`);
            res.setHeader("Retry-After", String(retryAfter));
            return res.status(429).json({ error: "Too many requests. Please wait a minute and try again." });
        }

        next();
    } catch (err) {
        console.error("gatewayRateLimiter error:", err.message);
        // Fail open on Redis error so gateway remains functional
        next();
    }
};
