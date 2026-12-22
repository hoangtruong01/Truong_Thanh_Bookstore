import { ref, readonly } from 'vue';

/**
 * Chế độ toàn màn hình cho trang làm việc liên tục (vd. POS): AdminLayout ẩn menu và
 * thanh trên khi bật. Tự tắt khi đổi trang (AdminLayout gọi setFocusMode(false)).
 */
const focusMode = ref(false);

export function useFocusMode() {
  function setFocusMode(value: boolean) {
    focusMode.value = value;
  }
  function toggleFocusMode() {
    focusMode.value = !focusMode.value;
  }
  return { focusMode: readonly(focusMode), setFocusMode, toggleFocusMode };
}

export default useFocusMode;
