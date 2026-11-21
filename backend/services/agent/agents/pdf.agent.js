import { getModelWithFallback, invokeModelWithRetry } from "../config/llmModels.js"
import { generatePdf } from "../utils/generatePdf.js"
import { getFromS3 } from "../utils/getFromS3.js"
import { uploadToS3 } from "../utils/uploadToS3.js"
import { deductCredits, refundCredits } from "../utils/deductCredits.js"
import { checkAgentLimit } from "../config/agentLimit.js"

export const pdfAgent = async (state) => {
    let creditsDeducted = false;
    try {
        await checkAgentLimit(state.userId, "pdf")

        const { model, fallbackModel, providerName, fallbackProviderName } = await getModelWithFallback("pdf", state.selectedModel)
        const prompt = `
        You are an expert document writer.

Return ONLY valid JSON.

Do NOT return markdown.

Do NOT return explanations.

Structure:

{
"title":"",
"subtitle":"",
"sections":[
{
"heading":"",
"points":[]
}
]
}

Generate 4-8 sections.

Each section should have 3-6 concise bullet points.

Topic:

${state.prompt}
        `

        const res = await invokeModelWithRetry(model, prompt, {
            userId: state.userId,
            agent: "pdf",
            fallbackModel,
            providerName,
            fallbackProviderName
        });

        const rawContent = res.content || "";
        const cleanContent = rawContent.replace(/^```json\s*/i, "").replace(/^```\s*/, "").replace(/```\s*$/, "").trim();
        const data = JSON.parse(cleanContent);

        const pdfBuffer = await generatePdf(data)

        const filename = `pdf-${Date.now()}.pdf`
        await uploadToS3(filename, pdfBuffer, "application/pdf")

        const downloadUrl = await getFromS3(filename, 24 * 60)

        // Deduct credits ONLY after successful generation and URL creation
        await deductCredits(state.userId, "pdf")
        creditsDeducted = true;

        return {
            ...state,
            artifacts: [{ type: "pdf", url: downloadUrl, title: data.title }],
            aiResponse: `# PDF Generated

**${data.title}**

📥 [Download PDF](${downloadUrl})

_Link expires in 10 minutes._`
        }

    } catch (error) {
        if (creditsDeducted) {
            try {
                await refundCredits(state.userId, "pdf");
            } catch (refundErr) {
                console.error("Failed to refund PDF credits:", refundErr);
            }
        }

        if (
            error.message === "Not enough credits." ||
            error.status === 400 ||
            error.message === "Billing service unavailable" ||
            error.status === 503 ||
            error.status === 429 ||
            error.statusCode === 429
        ) {
            throw error;
        }

        console.error("pdfAgent error:", error)
        return {
            ...state,
            aiResponse: error?.data?.message || error?.message || "failed to generate pdf"
        }
    }
}