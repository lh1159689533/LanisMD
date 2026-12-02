/**
 * 块手柄排查日志
 *
 * 默认不输出。需要排查手柄定位或事件问题时，在控制台执行
 * `localStorage.setItem('lanismd-debug-block-handle', '1')` 后刷新页面，
 * 再把手柄相关的输出贴出来即可。
 *
 * @changelog
 * | 版本   | 变更说明                         | 关联                                               |
 * | v1.0.0 | 初始实现：日志开关与统一前缀输出 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

const DEBUG_KEY = 'lanismd-debug-block-handle';

/** 是否开启块手柄日志 */
export function isHandleDebugEnabled(): boolean {
  try {
    return localStorage.getItem(DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

/** 按开关输出日志；关闭时几乎无开销 */
export function handleDebug(...args: unknown[]): void {
  if (!isHandleDebugEnabled()) return;
  console.log('[block-handle]', ...args);
}
