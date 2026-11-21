import dotenv from "dotenv"
dotenv.config()
import { ChatGroq } from "@langchain/groq"
import { ChatGoogleGenerativeAI } from "@langchain/google-genai"
import { ChatOpenRouter } from "@langchain/openrouter";

const groq = new ChatGroq({
    model: "openai/gpt-oss-120b"
})

const gemini = new ChatGoogleGenerativeAI({
    model: "gemini-3.6-flash"
})

const openrouter = new ChatOpenRouter({
    model: "deepseek/deepseek-chat",
    temperature: 0,
    maxTokens: 2500
})

export const isRateLimitOrQuotaError = (error) => {
    if (!error) return false;
    const status = error.status || error.statusCode || error.response?.status;
    if (status === 429 || status === 503) return true;

    const msg = (error.message || "").toLowerCase();
    return (
        msg.includes("429") ||
        msg.includes("rate limit") ||
        msg.includes("ratelimit") ||
        msg.includes("quota") ||
        msg.includes("resource_exhausted") ||
        msg.includes("too many requests") ||
        msg.includes("tpm") ||
        msg.includes("rpm") ||
        msg.includes("overloaded") ||
        msg.includes("503") ||
        msg.includes("service unavailable")
    );
};

export const extractRetryAfter = (error) => {
    if (!error) return 60;
    const headerVal = error.response?.headers?.["retry-after"] || error.headers?.["retry-after"];
    if (headerVal) {
        const parsed = parseInt(headerVal, 10);
        if (!isNaN(parsed) && parsed > 0) return Math.min(parsed, 60);
    }
    const msg = error.message || "";
    const match = msg.match(/try again in ([\d\.]+)s/i) || msg.match(/retry after ([\d\.]+)s/i);
    if (match && match[1]) {
        const parsed = Math.ceil(parseFloat(match[1]));
        if (!isNaN(parsed) && parsed > 0) return Math.min(parsed, 60);
    }
    return 60;
};

export const invokeModelWithRetry = async (primaryModel, promptOrMessages, options = {}) => {
    const {
        userId = "unknown",
        agent = "unknown",
        fallbackModel = null,
        providerName = "groq",
        fallbackProviderName = "gemini"
    } = options;

    const maxRetries = 2;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const result = await primaryModel.invoke(promptOrMessages);
            return result;
        } catch (error) {
            const isRateLimit = isRateLimitOrQuotaError(error);
            const retryAfterSec = extractRetryAfter(error);

            if (isRateLimit) {
                console.log(`[429 LLM DETECTED] service: agent, provider: ${providerName}, userId: ${userId}, Retry-After: ${retryAfterSec}`);
            }

            if (!isRateLimit || attempt === maxRetries) {
                if (isRateLimit && fallbackModel) {
                    console.log(`[LLM FALLBACK] Primary provider ${providerName} failed with 429/503 for agent ${agent}. Falling back to ${fallbackProviderName}...`);
                    try {
                        const fallbackResult = await fallbackModel.invoke(promptOrMessages);
                        return fallbackResult;
                    } catch (fallbackError) {
                        const fbRetryAfter = extractRetryAfter(fallbackError);
                        if (isRateLimitOrQuotaError(fallbackError)) {
                            console.log(`[429 LLM DETECTED] service: agent, provider: ${fallbackProviderName}, userId: ${userId}, Retry-After: ${fbRetryAfter}`);
                            const err = new Error("Too many requests. Please wait a minute and try again.");
                            err.status = 429;
                            err.statusCode = 429;
                            err.retryAfter = fbRetryAfter;
                            throw err;
                        }
                        throw fallbackError;
                    }
                }

                if (isRateLimit) {
                    const err = new Error("Too many requests. Please wait a minute and try again.");
                    err.status = 429;
                    err.statusCode = 429;
                    err.retryAfter = retryAfterSec;
                    throw err;
                }

                throw error;
            }

            // Exponential backoff: attempt 0 -> 1000ms, attempt 1 -> 2000ms, capped at 5000ms
            const waitMs = Math.min((retryAfterSec < 5 ? retryAfterSec * 1000 : (attempt + 1) * 1000), 5000);
            await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
    }
};

export const getModelWithFallback = async (agent, selectedModel) => {
    let primary = groq;
    let fallback = gemini;
    let primaryName = "groq";
    let fallbackName = "gemini";

    if (selectedModel) {
        if (selectedModel === "GPT") {
            primary = groq;
            fallback = gemini;
            primaryName = "groq";
            fallbackName = "gemini";
        } else if (selectedModel === "Gemini") {
            primary = gemini;
            fallback = groq;
            primaryName = "gemini";
            fallbackName = "groq";
        } else if (selectedModel === "Deepseek") {
            primary = openrouter;
            fallback = groq;
            primaryName = "openrouter";
            fallbackName = "groq";
        }
        return { model: primary, fallbackModel: fallback, providerName: primaryName, fallbackProviderName: fallbackName };
    }

    switch (agent) {
        case "chat":
        case "search":
        case "pdf":
        case "ppt":
        case "router":
            primary = groq;
            fallback = gemini;
            primaryName = "groq";
            fallbackName = "gemini";
            break;
        case "coding":
        case "pdf-rag":
        case "ppt-rag":
            primary = openrouter;
            fallback = groq;
            primaryName = "openrouter";
            fallbackName = "groq";
            break;
        case "imageAnalyzer":
            primary = gemini;
            fallback = groq;
            primaryName = "gemini";
            fallbackName = "groq";
            break;
        default:
            primary = groq;
            fallback = gemini;
            primaryName = "groq";
            fallbackName = "gemini";
    }

    return { model: primary, fallbackModel: fallback, providerName: primaryName, fallbackProviderName: fallbackName };
};

export const getModel = async (agent, selectedModel) => {
    const { model } = await getModelWithFallback(agent, selectedModel);
    return model;
};

