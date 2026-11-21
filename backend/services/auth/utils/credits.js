import mongoose from "mongoose";
import User from "../models/user.model.js";
import redis from "../../../shared/redis/redis.js";

export const COST = {
    chat: 1,
    search: 5,
    coding: 10,
    pdf: 10,
    ppt: 10,
    vision: 10
};

/**
 * Robust user lookup supporting MongoDB _id, Firebase UID, and Session ID
 */
export const findUser = async (userId) => {
    if (!userId) return null;
    let user = null;

    // 1. Try finding by MongoDB _id if valid ObjectId
    if (mongoose.isValidObjectId(userId)) {
        user = await User.findById(userId);
    }

    // 2. Try finding by firebaseUid
    if (!user) {
        user = await User.findOne({ firebaseUid: userId });
    }

    // 3. If userId is a Redis sessionId, resolve user from session
    if (!user) {
        try {
            const sessionData = await redis.get(`session-${userId}`);
            if (sessionData) {
                const parsed = JSON.parse(sessionData);
                if (parsed.userId && mongoose.isValidObjectId(parsed.userId)) {
                    user = await User.findById(parsed.userId);
                }
            }
        } catch (e) {}
    }

    return user;
};

/**
 * Checks credits for a user.
 * Reads Redis cache first. If cache is missing or lower than required cost,
 * reads authoritative balance from MongoDB and updates the Redis session.
 */
export const checkUserCredits = async (userId, agentType) => {
    const cost = COST[agentType] || 1;
    let balance = null;
    let source = "none";
    let sessionId = null;

    // 1. Check Redis session cache
    try {
        sessionId = await redis.get(`user-session-${userId}`);
        if (!sessionId && typeof userId === "string" && userId.length > 30) {
            const directSession = await redis.get(`session-${userId}`);
            if (directSession) sessionId = userId;
        }

        if (sessionId) {
            const sessionData = await redis.get(`session-${sessionId}`);
            if (sessionData) {
                const parsed = JSON.parse(sessionData);
                if (parsed.credits !== undefined) {
                    balance = Number(parsed.credits);
                    source = "redis";
                }
            }
        }
    } catch (e) {
        console.error("Redis session lookup error:", e.message);
    }

    // 2. If Redis cache has sufficient balance, allow immediately
    if (balance !== null && !isNaN(balance) && balance >= cost) {
        console.log(`[CREDIT CHECK] userId: ${userId}, balance: ${balance}, cost: ${cost}, source: ${source}`);
        return { allowed: true, balance, cost, source };
    }

    // 3. If cache is missing OR balance < cost, verify directly against MongoDB
    try {
        const user = await findUser(userId);
        if (!user) {
            console.error(`[CREDIT CHECK] User not found for userId: ${userId}`);
            return { allowed: false, notFound: true, error: "User not found" };
        }

        balance = Number(user.credits);
        source = "mongodb";
        console.log(`[CREDIT CHECK] userId: ${userId}, balance: ${balance}, cost: ${cost}, source: ${source}`);

        // Refresh Redis session cache with authoritative balance
        try {
            const effectiveSessionId = sessionId || await redis.get(`user-session-${user._id}`);
            if (effectiveSessionId) {
                const sData = await redis.get(`session-${effectiveSessionId}`);
                if (sData) {
                    const parsed = JSON.parse(sData);
                    parsed.credits = user.credits;
                    parsed.totalCredits = user.totalCredits;
                    await redis.set(`session-${effectiveSessionId}`, JSON.stringify(parsed), "EX", 7 * 24 * 60 * 60);
                }
            }
        } catch (rErr) {
            console.error("Failed to refresh Redis session from MongoDB:", rErr.message);
        }

        if (balance < cost) {
            return { allowed: false, balance, cost, source, error: "Not enough credits." };
        }

        return { allowed: true, balance, cost, source };
    } catch (dbErr) {
        console.error("MongoDB credit check failed:", dbErr);
        return { allowed: false, serviceUnavailable: true, error: "Billing service unavailable" };
    }
};

/**
 * Deducts credits directly from MongoDB and refreshes Redis session cache.
 */
export const deductUserCredits = async (userId, agentType) => {
    const cost = COST[agentType] || 1;
    try {
        const user = await findUser(userId);
        if (!user) {
            return { success: false, notFound: true, error: "User not found" };
        }

        const balance = Number(user.credits);
        console.log(`[CREDIT DEDUCT] userId: ${userId}, balance: ${balance}, cost: ${cost}, source: mongodb`);

        if (balance < cost) {
            return { success: false, balance, cost, error: "Not enough credits." };
        }

        user.credits -= cost;
        await user.save();

        // Refresh / invalidate Redis session cache after deduction
        try {
            const sessionId = await redis.get(`user-session-${user._id}`);
            if (sessionId) {
                const sData = await redis.get(`session-${sessionId}`);
                if (sData) {
                    const parsed = JSON.parse(sData);
                    parsed.credits = user.credits;
                    parsed.totalCredits = user.totalCredits;
                    await redis.set(`session-${sessionId}`, JSON.stringify(parsed), "EX", 7 * 24 * 60 * 60);
                }
            }
        } catch (rErr) {
            console.error("Failed to update Redis session after deduction:", rErr.message);
        }

        return { success: true, credits: user.credits };
    } catch (err) {
        console.error("deductUserCredits error:", err);
        return { success: false, serviceUnavailable: true, error: "Billing service unavailable" };
    }
};

/**
 * Refunds credits directly to MongoDB and refreshes Redis session cache.
 */
export const refundUserCredits = async (userId, agentType) => {
    const cost = COST[agentType] || 1;
    try {
        const user = await findUser(userId);
        if (!user) {
            console.error(`[CREDIT REFUND] User not found for userId: ${userId}`);
            return { success: false, notFound: true, error: "User not found" };
        }

        user.credits += cost;
        await user.save();
        console.log(`[CREDIT REFUND] userId: ${userId}, refunded: ${cost}, newBalance: ${user.credits}, source: mongodb`);

        try {
            const sessionId = await redis.get(`user-session-${user._id}`);
            if (sessionId) {
                const sData = await redis.get(`session-${sessionId}`);
                if (sData) {
                    const parsed = JSON.parse(sData);
                    parsed.credits = user.credits;
                    parsed.totalCredits = user.totalCredits;
                    await redis.set(`session-${sessionId}`, JSON.stringify(parsed), "EX", 7 * 24 * 60 * 60);
                }
            }
        } catch (rErr) {
            console.error("Failed to update Redis session after refund:", rErr.message);
        }

        return { success: true, credits: user.credits };
    } catch (err) {
        console.error("refundUserCredits error:", err);
        return { success: false, serviceUnavailable: true, error: "Billing service unavailable" };
    }
};
