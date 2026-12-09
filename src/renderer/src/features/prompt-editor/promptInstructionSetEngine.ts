import { PROMPT_TEXT_INSTRUCTION_SET_PARAMETER } from './promptInstructionSetParameters'

export const hasPromptTextToken = (instructionSetText: string): boolean =>
  instructionSetText.includes(PROMPT_TEXT_INSTRUCTION_SET_PARAMETER.token)

export const applyPromptInstructionSets = (
  promptText: string,
  instructionSetTexts: readonly string[]
): string =>
  // Each later instruction set wraps the text produced by the instruction sets before it.
  instructionSetTexts.reduce(
    (text, instructionSetText) =>
      hasPromptTextToken(instructionSetText)
        ? instructionSetText.replaceAll(PROMPT_TEXT_INSTRUCTION_SET_PARAMETER.token, text)
        : text,
    promptText
  )
