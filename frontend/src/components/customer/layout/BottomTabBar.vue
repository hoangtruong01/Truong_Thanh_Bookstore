<template>
  <!-- Phones only (below md). CustomerLayout hides it on pages that have their own bottom bar. -->
  <nav
    aria-label="Điều hướng nhanh"
    class="md:hidden fixed inset-x-0 bottom-0 z-40 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]"
    data-testid="bottom-tab-bar"
  >
    <ul class="grid grid-cols-4">
      <li v-for="tab in tabs" :key="tab.key">
        <router-link
          :to="tab.to"
          :aria-current="tab.active ? 'page' : undefined"
          :aria-label="tab.ariaLabel"
          :data-testid="`tab-${tab.key}`"
          class="relative flex flex-col items-center justify-center gap-0.5 min-h-14 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:bg-red-50"
          :class="tab.active ? 'text-[#dc2626]' : 'text-slate-500 hover:text-slate-800'"
        >
          <span class="relative">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-6 h-6" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" :d="tab.icon" />
            </svg>
            <span
              v-if="tab.key === 'cart' && cartStore.itemsCount > 0"
              class="absolute -top-1.5 -right-2.5 min-w-5 h-5 px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center"
              data-testid="tab-cart-badge"
            >
              {{ cartStore.itemsCount > 99 ? '99+' : cartStore.itemsCount }}
            </span>
          </span>
          <span>{{ tab.label }}</span>
        </router-link>
      </li>
    </ul>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'

const route = useRoute()
const authStore = useAuthStore()
const cartStore = useCartStore()

const ICONS = {
  home: 'm2.25 12 8.954-8.955a1.126 1.126 0 0 1 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25',
  catalog:
    'M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z',
  cart: 'M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 0 0-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 0 0-16.536-1.84M7.5 14.25 5.106 5.272M6 20.25a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Zm12.75 0a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z',
  account:
    'M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z',
}

const ACCOUNT_ROUTES = ['MyOrders', 'OrderDetail', 'GuestOrderDetail', 'Addresses', 'Wishlist']

const tabs = computed(() => {
  const name = String(route.name ?? '')
  const cartLabel = cartStore.itemsCount > 0 ? `Giỏ hàng, ${cartStore.itemsCount} sản phẩm` : undefined
  return [
    { key: 'home', label: 'Trang chủ', to: '/', icon: ICONS.home, active: name === 'Home', ariaLabel: undefined },
    { key: 'catalog', label: 'Danh mục', to: '/products', icon: ICONS.catalog, active: name === 'ProductList', ariaLabel: undefined },
    { key: 'cart', label: 'Giỏ hàng', to: '/cart', icon: ICONS.cart, active: name === 'Cart', ariaLabel: cartLabel },
    {
      key: 'account',
      label: 'Tài khoản',
      to: authStore.isAuthenticated ? '/my-orders' : '/login',
      icon: ICONS.account,
      active: ACCOUNT_ROUTES.includes(name),
      ariaLabel: authStore.isAuthenticated ? undefined : 'Tài khoản (đăng nhập)',
    },
  ]
})
</script>
