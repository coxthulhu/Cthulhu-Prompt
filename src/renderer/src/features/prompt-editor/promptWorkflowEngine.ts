import { PROMPT_TEXT_WORKFLOW_PARAMETER } from './promptWorkflowParameters'

export const hasPromptTextToken = (workflowText: string): boolean =>
  workflowText.includes(PROMPT_TEXT_WORKFLOW_PARAMETER.token)

export const applyPromptWorkflows = (
  promptText: string,
  workflowTexts: readonly string[]
): string =>
  // Each later workflow wraps the text produced by the workflows before it.
  workflowTexts.reduce(
    (text, workflowText) =>
      hasPromptTextToken(workflowText)
        ? workflowText.replaceAll(PROMPT_TEXT_WORKFLOW_PARAMETER.token, text)
        : text,
    promptText
  )
