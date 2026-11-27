import type { ObjectDirective } from 'vue';

export const REPEAT_INTERVAL = 100;
export const REPEAT_DELAY = 600;

export interface RepeatClickOptions {
  interval?: number;
  delay?: number;
  handler: (...args: unknown[]) => unknown;
}

/**
 * 判断绑定值是不是裸函数（而非配置对象）
 *
 * 原本用 lodash-es 的 isFunction，会把 lodash 拉进入口 chunk；指令注册在 main.ts，
 * 首屏并不需要它，所以换成原生判断。
 */
const isHandler = (value: unknown): value is RepeatClickOptions['handler'] => typeof value === 'function';

export const vRepeatClick: ObjectDirective<HTMLElement, RepeatClickOptions | RepeatClickOptions['handler']> = {
  beforeMount(el, binding) {
    const value = binding.value;
    const { interval = REPEAT_INTERVAL, delay = REPEAT_DELAY } = isHandler(value) ? {} : value;

    let intervalId: ReturnType<typeof setInterval> | undefined;
    let delayId: ReturnType<typeof setTimeout> | undefined;

    const handler = () => (isHandler(value) ? value() : value.handler());

    const clear = () => {
      if (delayId) {
        clearTimeout(delayId);
        delayId = undefined;
      }
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = undefined;
      }
    };

    el.addEventListener('mousedown', (evt: MouseEvent) => {
      if (evt.button !== 0) return;
      clear();
      handler();

      document.addEventListener('mouseup', () => clear(), {
        once: true,
      });

      delayId = setTimeout(() => {
        intervalId = setInterval(() => {
          handler();
        }, interval);
      }, delay);
    });
  },
};
