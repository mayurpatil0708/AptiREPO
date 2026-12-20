import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { OptionGroup } from '../src/components/OptionGroup.tsx'

describe('OptionGroup', () => {
  it('supports accessible radio selection including option 0', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <OptionGroup
        name="opt-test"
        options={['First', 'Second', 'Third', 'Fourth']}
        selected={null}
        onChange={onChange}
      />,
    )
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(4)
    await user.click(radios[0]!)
    expect(onChange).toHaveBeenCalledWith(0)
  })
})
