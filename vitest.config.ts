import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // solver 测试跑在 node；dom 测试通过文件头 @vitest-environment jsdom 切换
    css: false,
    // 受限沙箱中 worker 销毁会触发 kill EACCES，vmThreads 池在同一进程内运行可规避
    pool: 'vmThreads',
  },
});
