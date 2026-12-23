import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reactive } from 'vue'
import { mount, RouterLinkStub } from '@vue/test-utils'
import AccountTabs from '../AccountTabs.vue'
import { OPEN_PROFILE_KEY } from '../accountNav'

const route = reactive<{ name: string }>({ name: 'MyOrders' })
vi.mock('vue-router', () => ({ useRoute: () => route }))

function mountTabs(openProfile = vi.fn()) {
  return mount(AccountTabs, {
    global: {
      stubs: { 'router-link': RouterLinkStub },
      provide: { [OPEN_PROFILE_KEY as symbol]: openProfile },
    },
  })
}

function currentTabs(wrapper: ReturnType<typeof mountTabs>) {
  return wrapper.findAll('[aria-current="page"]').map((el) => el.text())
}

describe('AccountTabs', () => {
  beforeEach(() => {
    route.name = 'MyOrders'
  })

  it('lists the four account sections in order', () => {
    const wrapper = mountTabs()
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual(['Đơn hàng', 'Địa chỉ', 'Yêu thích', 'Thông tin'])
    expect(wrapper.findAllComponents(RouterLinkStub).map((l) => l.props('to'))).toEqual([
      '/my-orders',
      '/addresses',
      '/wishlist',
    ])
  })

  it.each([
    ['MyOrders', 'Đơn hàng'],
    ['OrderDetail', 'Đơn hàng'],
    ['Addresses', 'Địa chỉ'],
    ['Wishlist', 'Yêu thích'],
  ])('marks exactly one tab active on route %s', (name, label) => {
    route.name = name
    expect(currentTabs(mountTabs())).toEqual([label])
  })

  it('marks no tab active outside the account pages', () => {
    route.name = 'Home'
    expect(currentTabs(mountTabs())).toEqual([])
  })

  it('"Thông tin" opens the account-info modal provided by the layout', async () => {
    const openProfile = vi.fn()
    const wrapper = mountTabs(openProfile)
    await wrapper.get('[data-testid="account-tab-info"]').trigger('click')
    expect(openProfile).toHaveBeenCalledTimes(1)
  })
})
