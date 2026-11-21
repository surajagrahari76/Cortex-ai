import { getModelWithFallback, invokeModelWithRetry } from "../config/llmModels.js"
import { generatePpt } from "../utils/generatePpt.js"
import { getFromS3 } from "../utils/getFromS3.js"
import { uploadToS3 } from "../utils/uploadToS3.js"
import { deductCredits, refundCredits } from "../utils/deductCredits.js"
import { checkAgentLimit } from "../config/agentLimit.js"

export const pptAgent = async (state) => {
    let creditsDeducted = false;
    try {
        await checkAgentLimit(state.userId, "ppt")
        const { model, fallbackModel, providerName, fallbackProviderName } = await getModelWithFallback("ppt", state.selectedModel)
        const prompt = `You are a professional presentation designer.

Return ONLY valid JSON.

Format:

{
"title":"",
"subtitle":"",
"slides":[
{
"title":"",
"points":[
"",
"",
"",
""
]
}
]
}

Rules:

- Generate exactly 6 content slides.
- Each slide should have 4-6 concise bullet points.
- No markdown.
- No explanation.
- No code block.
- Return ONLY JSON.

Topic:

${state.prompt}`

        const res = await invokeModelWithRetry(model, prompt, {
            userId: state.userId,
            agent: "ppt",
            fallbackModel,
            providerName,
            fallbackProviderName
        });

        const rawContent = res.content || "";
        const cleanContent = rawContent.replace(/^```json\s*/i, "").replace(/^```\s*/, "").replace(/```\s*$/, "").trim();
        const data = JSON.parse(cleanContent);

        const ppt = await generatePpt(data)
        const buffer = await ppt.write({
            outputType: "nodebuffer"
        })

        const filename = `ppt-${Date.now()}.pptx`

        await uploadToS3(filename, buffer, "application/vnd.openxmlformats-officedocument.presentationml.presentation")
        const downloadUrl = await getFromS3(filename, 24 * 60 * 60)

        // Deduct credits ONLY after successful generation and URL creation
        await deductCredits(state.userId, "ppt")
        creditsDeducted = true;

        return {
            ...state,
            artifacts: [{ type: "ppt", url: downloadUrl, title: data.title }],
            aiResponse: `# ✅ Presentation Generated

**${data.title}**

📥 [Download PPT](${downloadUrl})

_Link expires in 10 minutes._`
        }

    } catch (error) {
        if (creditsDeducted) {
            try {
                await refundCredits(state.userId, "ppt");
            } catch (refundErr) {
                console.error("Failed to refund PPT credits:", refundErr);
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

        console.error("pptAgent error:", error)
        return {
            ...state,
            aiResponse: error?.data?.message || error?.message || "failed to generate ppt"
        }
    }
}