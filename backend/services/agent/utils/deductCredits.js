import { deductUserCredits, refundUserCredits } from "./credits.js";

export const deductCredits = async (userId, agent) => {
    const result = await deductUserCredits(userId, agent);

    if (!result.success) {
        if (result.notFound) {
            const err = new Error("User not found");
            err.status = 404;
            err.data = { message: "User not found" };
            throw err;
        }

        if (result.error === "Not enough credits.") {
            const err = new Error("Not enough credits.");
            err.status = 400;
            err.data = { message: "Not enough credits." };
            throw err;
        }

        const err = new Error("Billing service unavailable");
        err.status = 503;
        err.data = { message: "Billing service unavailable" };
        throw err;
    }

    return result;
};

export const refundCredits = async (userId, agent) => {
    try {
        const result = await refundUserCredits(userId, agent);
        return result;
    } catch (err) {
        console.error("refundCredits error:", err);
    }
};
