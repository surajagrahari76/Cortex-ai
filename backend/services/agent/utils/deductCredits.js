import axios from "axios"

export const deductCredits = async (userId, agent) => {
    try {
        const INTERNAL_KEY = (process.env.INTERNAL_API_KEY || "").replace(/[^\x21-\x7E]/g, "").trim();
        const { data } = await axios.post(
            `${process.env.AUTH_SERVICE}/deduct-credits`,
            { userId, agent },
            {
                headers: {
                    "x-internal-key": INTERNAL_KEY
                },
                timeout: 10000
            }
        )
        return data
    } catch (error) {
        const status = error.response?.status;
        console.error("deductCredits error. Status:", status || error.code || error.message);

        if (status === 400 && error.response?.data?.message === "Not enough credits.") {
            const err = new Error("Not enough credits.");
            err.status = 400;
            err.data = { message: "Not enough credits." };
            throw err;
        }

        if (status === 404) {
            const err = new Error(error.response?.data?.message || "User not found");
            err.status = 404;
            err.data = { message: err.message };
            throw err;
        }

        const err = new Error("Billing service unavailable");
        err.status = 503;
        err.data = { message: "Billing service unavailable" };
        throw err;
    }
}