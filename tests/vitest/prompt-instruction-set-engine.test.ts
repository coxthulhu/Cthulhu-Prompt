import { describe, expect, it } from 'vitest'
import {
  applyPromptInstructionSets,
  hasPromptTextToken
} from '@renderer/features/prompt-editor/promptInstructionSetEngine'

describe('instruction set engine', () => {
  it('replaces every prompt text token', () => {
    expect(
      applyPromptInstructionSets('Prompt', [
        'First [[PROMPT_TEXT]] between [[PROMPT_TEXT]] last'
      ])
    ).toBe('First Prompt between Prompt last')
  })

  it('applies selected instruction sets in order', () => {
    expect(
      applyPromptInstructionSets('Prompt', [
        'Inner [[PROMPT_TEXT]] wrapper',
        'Instruction set prefix\n\n[[PROMPT_TEXT]]\n\nInstruction set suffix'
      ])
    ).toBe('Instruction set prefix\n\nInner Prompt wrapper\n\nInstruction set suffix')
  })

  it('ignores instruction sets without the prompt text token', () => {
    expect(applyPromptInstructionSets('Prompt', ['No insertion point'])).toBe('Prompt')
    expect(hasPromptTextToken('[[prompt_text]]')).toBe(false)
  })
})
