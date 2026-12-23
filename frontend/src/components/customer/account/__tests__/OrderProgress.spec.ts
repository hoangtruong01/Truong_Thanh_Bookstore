import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import OrderProgress from '../OrderProgress.vue'
import { getOrderProgressStep } from '../orderProgress'

describe('getOrderProgressStep (Đã đặt → Đã xác nhận → Đang giao → Đã giao)', () => {
  it.each([
    ['PENDING', 0],
    ['CONFIRMED', 1],
    ['PROCESSING', 1],
    ['SHIPPING', 2],
    ['DELIVERED', 3],
    ['COMPLETED', 3],
  ])('%s reaches step %i', (status, step) => {
    expect(getOrderProgressStep(status)).toBe(step)
  })

  it.each(['CANCELLED', 'RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURNED', 'SOMETHING_NEW', '', null, undefined])(
    '%s leaves the normal flow (status pill only)',
    (status) => {
      expect(getOrderProgressStep(status as any)).toBeNull()
    },
  )
})

describe('OrderProgress', () => {
  function states(status: string) {
    return mount(OrderProgress, { props: { status } })
      .findAll('li')
      .map((li) => li.attributes('data-state'))
  }

  it('shows reached steps as done and the next one as waiting', () => {
    expect(states('PENDING')).toEqual(['done', 'next', 'todo', 'todo'])
    expect(states('SHIPPING')).toEqual(['done', 'done', 'done', 'next'])
    expect(states('DELIVERED')).toEqual(['done', 'done', 'done', 'done'])
  })

  it('marks the last reached step as the current one for assistive tech', () => {
    const wrapper = mount(OrderProgress, { props: { status: 'CONFIRMED' } })
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Đã xác nhận')
  })

  it.each(['CANCELLED', 'RETURNED'])('renders nothing for %s', (status) => {
    const wrapper = mount(OrderProgress, { props: { status } })
    expect(wrapper.find('[data-testid="order-progress"]').exists()).toBe(false)
  })
})
