import { describe, expect, it } from 'vitest'
import {
  applyPromptRulesets,
  hasPromptTextToken
} from '@renderer/features/prompt-editor/promptRulesetEngine'

describe('ruleset engine', () => {
  it('replaces every prompt text token', () => {
    expect(
      applyPromptRulesets('Prompt', [
        'First [[PROMPT_TEXT]] between [[PROMPT_TEXT]] last'
      ])
    ).toBe('First Prompt between Prompt last')
  })

  it('applies selected rulesets in order', () => {
    expect(
      applyPromptRulesets('Prompt', [
        'Inner [[PROMPT_TEXT]] wrapper',
        'Ruleset prefix\n\n[[PROMPT_TEXT]]\n\nRuleset suffix'
      ])
    ).toBe('Ruleset prefix\n\nInner Prompt wrapper\n\nRuleset suffix')
  })

  it('ignores rulesets without the prompt text token', () => {
    expect(applyPromptRulesets('Prompt', ['No insertion point'])).toBe('Prompt')
    expect(hasPromptTextToken('[[prompt_text]]')).toBe(false)
  })
})
