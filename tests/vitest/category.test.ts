import { describe, expect, it } from 'vitest'
import {
  hasCategoryDisplayNameConflict,
  normalizeCategoryDisplayName,
  normalizeCategoryShortDescription,
  type Category
} from '@shared/domain/category/Category'

/** Stable category fixtures used by category validation tests. */
const categories: Category[] = [
  {
    id: 'category-1',
    displayName: 'Code Review',
    shortDescription: null,
    initialPromptText: ''
  },
  {
    id: 'category-2',
    displayName: 'Testing',
    shortDescription: 'Testing prompts.',
    initialPromptText: ''
  }
]

describe('categories', () => {
  it('trims names and detects case-insensitive conflicts within one root', () => {
    expect(normalizeCategoryDisplayName('  Code Review  ')).toBe('Code Review')
    expect(normalizeCategoryShortDescription('  Testing prompts.  ')).toBe('Testing prompts.')
    expect(normalizeCategoryShortDescription('   ')).toBeNull()
    expect(hasCategoryDisplayNameConflict(categories, ' code review ')).toBe(true)
    expect(hasCategoryDisplayNameConflict(categories, 'CODE REVIEW', 'category-1')).toBe(false)
    expect(hasCategoryDisplayNameConflict(categories, 'Documentation')).toBe(false)
  })
})
