import { PROMPT_TEXT_RULESET_PARAMETER } from './promptRulesetParameters'

export const hasPromptTextToken = (rulesetText: string): boolean =>
  rulesetText.includes(PROMPT_TEXT_RULESET_PARAMETER.token)

export const applyPromptRulesets = (
  promptText: string,
  rulesetTexts: readonly string[]
): string =>
  // Each later ruleset wraps the text produced by the rulesets before it.
  rulesetTexts.reduce(
    (text, rulesetText) =>
      hasPromptTextToken(rulesetText)
        ? rulesetText.replaceAll(PROMPT_TEXT_RULESET_PARAMETER.token, text)
        : text,
    promptText
  )
