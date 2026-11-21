import { getModelWithFallback, invokeModelWithRetry } from "../config/llmModels.js"
import { agent } from "../controllers/agent.controller.js"

export const router = async (state) => {

  if(state.file){
if(state.file.mimetype==="application/pdf"){
    return {
      ...state,
      agent:"pdfRag"
    }
  }

  if(
    state.file.mimetype === "application/vnd.ms-powerpoint" ||
    state.file.mimetype === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ){
    return {
      ...state,
      agent:"pptRag"
    }
  }

    if(state.file.mimetype.startsWith("image/")){
    return {
      ...state,
      agent:"imageAnalyzer"
    }
  }
  }

  if (state.agent && state.agent !== "auto") {
    return {
      ...state,
      agent: state.agent
    }
  }

  


  const { model, fallbackModel, providerName, fallbackProviderName } = await getModelWithFallback("router")
  const prompt = `You are an agent router.

Available agents:

- chat
- search
- coding
- pdf
- ppt
- vision 

Rules:

chat:
General conversation,
explanations,
learning,
questions.

search:
Current events,
latest information,
news,
recent developments,
internet lookup.

coding:
Generate code,
debug code,
build projects,
architecture,
API design.

pdf:
Questions about generate PDFs
or document context.

ppt:
Questions about generate ppts
or ppt context.

vision:
  Generate image,
  create image

Return ONLY one word:

chat
search
coding
pdf
ppt
vision

User Query:
 ${state.prompt}
`

  const response = await invokeModelWithRetry(model, prompt, {
    userId: state.userId,
    agent: "router",
    fallbackModel,
    providerName,
    fallbackProviderName
  });

  return {
    ...state,
    agent: (response.content || "")
      .trim()
      .toLowerCase()
  }



}