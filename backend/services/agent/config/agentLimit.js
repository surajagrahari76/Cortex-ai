import redis from "../../../shared/redis/redis.js"

const Limits = {
    chat: 60,
    coding: 30,
    pdf: 15,
    ppt: 15,
    image: 15,
    vision: 15,
    search: 30
}

export const checkAgentLimit = async (userId, agent) => {
    try {
        const max = Limits[agent] || Limits["chat"]
        const key = `rate:${userId}:${agent}`
        const count = await redis.incr(key)
        if (count == 1) {
            await redis.expire(key, 60)
        }

        const ttl = await redis.ttl(key)
        const retryAfter = ttl > 0 ? ttl : 60

        if (count > max) {
            console.log(`[429 RATE LIMIT] service: agent, limiter: checkAgentLimit, userId: ${userId}, Retry-After: ${retryAfter}`);

            const error = new Error("Too many requests. Please wait a minute and try again.");
            error.status = 429
            error.statusCode = 429
            error.retryAfter = retryAfter
            error.data = {
                success: false,
                agent,
                limit: max,
                retryAfter,
                error: "Too many requests. Please wait a minute and try again."
            }

            throw error
        }

        return {
            remaining: max - count,
            limit: max
        }
    } catch (err) {
        if (err.status === 429) throw err;
        console.error("checkAgentLimit error:", err.message);
        return { remaining: 10, limit: 60 };
    }
}