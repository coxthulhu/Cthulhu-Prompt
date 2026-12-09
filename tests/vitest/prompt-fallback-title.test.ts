import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROMPT_INSTRUCTION_SET_FALLBACK_TITLE,
  getPromptDisplayTitle,
  resolvePromptTitleUpdate,
  resolvePromptTitleUpdateForPromptIds,
  type PromptFallbackTitleCandidate
} from '@shared/domain/prompt/promptFallbackTitle'

const prompts: PromptFallbackTitleCandidate[] = [
  { id: 'active-new-prompt', title: 'New Task', fallbackTitle: '' },
  { id: 'fallback-new-prompt', title: '', fallbackTitle: 'New Task' }
]

describe('prompt fallback title helpers', () => {
  it('shows the explicit title before the fallback title', () => {
    expect(getPromptDisplayTitle({ title: 'Custom title', fallbackTitle: 'New Task' })).toBe(
      'Custom title'
    )
  })

  it('shows the fallback title when the explicit title is blank', () => {
    expect(getPromptDisplayTitle({ title: '   ', fallbackTitle: 'New Task' })).toBe('New Task')
  })

  it('clears the fallback title when setting an explicit title', () => {
    expect(
      resolvePromptTitleUpdate({
        prompts,
        promptId: 'fallback-new-prompt',
        currentTitle: '',
        currentFallbackTitle: 'New Task',
        nextTitle: 'Renamed prompt'
      })
    ).toEqual({ title: 'Renamed prompt', fallbackTitle: '' })
  })

  it('regenerates from the base fallback when clearing an explicit title', () => {
    expect(
      resolvePromptTitleUpdate({
        prompts,
        promptId: 'clear-title-target',
        currentTitle: 'Clear Me',
        currentFallbackTitle: 'Old fallback',
        nextTitle: ''
      })
    ).toEqual({ title: '', fallbackTitle: 'New Task 1' })
  })

  it('preserves an already untitled prompt fallback when it is available', () => {
    expect(
      resolvePromptTitleUpdate({
        prompts,
        promptId: 'existing-untitled',
        currentTitle: '',
        currentFallbackTitle: 'New Task 2',
        nextTitle: ''
      })
    ).toEqual({ title: '', fallbackTitle: 'New Task 2' })
  })

  it('deduplicates an already untitled prompt fallback when it collides', () => {
    expect(
      resolvePromptTitleUpdate({
        prompts,
        promptId: 'existing-untitled',
        currentTitle: '',
        currentFallbackTitle: 'New Task',
        nextTitle: ''
      })
    ).toEqual({ title: '', fallbackTitle: 'New Task 1' })
  })

  it('increments an existing numeric fallback suffix when it collides', () => {
    expect(
      resolvePromptTitleUpdate({
        prompts: [
          { id: 'existing-new-prompt-1', title: '', fallbackTitle: 'New Task 1' }
        ],
        promptId: 'moved-new-prompt-1',
        currentTitle: '',
        currentFallbackTitle: 'New Task 1',
        nextTitle: ''
      })
    ).toEqual({ title: '', fallbackTitle: 'New Task 2' })
  })

  it('resolves sibling candidates from prompt ids', () => {
    const promptById = new Map(prompts.map((prompt) => [prompt.id, prompt]))

    expect(
      resolvePromptTitleUpdateForPromptIds({
        promptIds: ['active-new-prompt', 'missing-prompt', 'fallback-new-prompt'],
        lookupPrompt: (promptId) => promptById.get(promptId),
        promptId: 'new-prompt',
        nextTitle: ''
      })
    ).toEqual({ title: '', fallbackTitle: 'New Task 1' })
  })

  it('numbers instruction set fallback titles from New Instruction Set', () => {
    expect(
      resolvePromptTitleUpdate({
        prompts: [
          { id: 'instruction-set-1', title: '', fallbackTitle: 'New Instruction Set' },
          { id: 'instruction-set-2', title: '', fallbackTitle: 'New Instruction Set 1' }
        ],
        promptId: 'instruction-set-3',
        nextTitle: '',
        defaultFallbackTitle: DEFAULT_PROMPT_INSTRUCTION_SET_FALLBACK_TITLE
      })
    ).toEqual({ title: '', fallbackTitle: 'New Instruction Set 2' })
  })
})
