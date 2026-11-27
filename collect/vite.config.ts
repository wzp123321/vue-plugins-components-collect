import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'path';
import vue from '@vitejs/plugin-vue';
import AutoImport from 'unplugin-auto-import/vite';
import Components from 'unplugin-vue-components/vite';
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers';

import requireTransform from 'vite-plugin-require-transform';
import { compression } from 'vite-plugin-compression2';
import { visualizer } from 'rollup-plugin-visualizer';

// https://vitejs.dev/config/
export default ({ mode }) => {
  return defineConfig({
    // baseUrl: './',
    resolve: {
      // 别名
      alias: [
        {
          find: '@',
          replacement: resolve(__dirname, 'src'),
        },
        {
          find: './cptable',
          replacement: 'cptable',
        },
      ],
      // 支持的后缀
      extensions: ['.js', '.ts', '.tsx', '.jsx', '.vue', '.less'],
    },
    css: {
      preprocessorOptions: {
        less: {
          javascriptEnabled: true,
        },
      },
    },
    // 开发选项
    server: {
      port: Number(loadEnv(mode, process.cwd()).VITE_DEV_SERVER_PORT),
      host: '0.0.0.0',
      fs: {
        strict: false, // 解决Unrestricted file system access  vite对根目录的访问做了限制
      },
    },
    build: {
      sourcemap: false,
      outDir: 'dist/pluginComponent-web',
      rollupOptions: {
        output: {
          // 分组原则：vue 核心生态必须同组（共享 @vue/shared，拆开会跨组循环初始化）；
          // 重型库按封闭生态各自成组，通用小依赖交 rollup 自动归置。
          manualChunks(id: string) {
            // 构建期虚拟模块（不带 node_modules 路径）：体积极小，却被入口和所有懒加载
            // chunk 共同引用。不显式归组时 rollup 会把它们塞进「碰巧第一个引用到」的大
            // chunk —— 曾把 __vitePreload 塞进 univer，导致首屏被迫下载 11.5MB 的表格套件。
            // 统一钉到 vue-vendor（入口本来就要加载），切掉这些误连的静态边。
            if (
              id.includes('vite/preload-helper') ||
              id.includes('plugin-vue:export-helper') ||
              id.includes('commonjsHelpers')
            ) {
              return 'vue-vendor';
            }
            if (!id.includes('node_modules')) return;
            // vue 生态：拆开会因共享 @vue/shared 触发 "Cannot access 'tc' before initialization"
            if (
              /[\\/]node_modules[\\/](vue|@vue|@vueuse|element-plus|@element-plus|pinia)[\\/]/.test(id)
            ) {
              return 'vue-vendor';
            }
            // lodash-es 被 element-plus、vxe、@logicflow 共同依赖。不显式归组时 rollup 会把
            // 它停靠进 logicflow chunk，于是 vue-vendor 反过来静态 import logicflow —— 首屏被迫
            // 下载 388KB 的流程图套件（实测 26 个 lodash 符号由 vue-vendor 向 logicflow 取）。
            // 钉进 vue-vendor（入口必然加载）即可切断这条反向边。
            if (/[\\/]node_modules[\\/]lodash-es[\\/]/.test(id)) return 'vue-vendor';
            // univer 表格套件 + React 运行时（preset 的 peer 依赖，须同组封闭）
            if (
              /[\\/]node_modules[\\/](@univerjs|react|react-dom|scheduler|cmdk|sonner|react-remove-scroll|react-remove-scroll-bar|react-style-singleton|use-callback-ref|use-sidecar)[\\/]/.test(
                id,
              )
            ) {
              return 'univer';
            }
            // rxjs 独立：antv 页面与 univer 共用，并入任一组都会把整组拖入该页
            if (/[\\/]node_modules[\\/]rxjs[\\/]/.test(id)) return 'rxjs';
            // visactor：vchart 与 vtable 共享 vrender/vutils 底层，合并避免跨组循环
            if (/[\\/]node_modules[\\/]@visactor[\\/]/.test(id)) return 'visactor';
            // 其余重型库各自成组
            if (/[\\/]node_modules[\\/]three[\\/]/.test(id)) return 'three';
            if (/[\\/]node_modules[\\/](babylonjs|babylonjs-gui)[\\/]/.test(id)) return 'babylonjs';
            if (/[\\/]node_modules[\\/]d3[\\/]/.test(id)) return 'd3';
            if (/[\\/]node_modules[\\/]@antv[\\/]/.test(id)) return 'antv';
            if (/[\\/]node_modules[\\/](vxe-table|vxe-pc-ui|xe-utils)[\\/]/.test(id)) return 'vxe';
            if (/[\\/]node_modules[\\/]@tiptap[\\/]/.test(id)) return 'tiptap';
            if (/[\\/]node_modules[\\/](codemirror|@codemirror)[\\/]/.test(id)) return 'codemirror';
            if (/[\\/]node_modules[\\/]@logicflow[\\/]/.test(id)) return 'logicflow';
            if (/[\\/]node_modules[\\/]frappe-gantt[\\/]/.test(id)) return 'frappe-gantt';
            if (id.includes('echarts') || id.includes('zrender')) return 'echarts';
            // 表格文件读写：univer / tabulator / 导出页共用
            if (/[\\/]node_modules[\\/](xlsx|exceljs)[\\/]/.test(id)) return 'sheet-io';
            if (id.includes('axios')) return 'axios';
            if (id.includes('vue3-slide-verify')) return 'vue3-slide-verify';
            return;
          },
          entryFileNames: 'js/[name].[hash].js', // 用于命名代码拆分时创建的共享块的输出命名
          chunkFileNames: 'js/[name].[hash].js', // 用于输出静态资源的命名，[ext]表示文件扩展名
          assetFileNames: '[ext]/[name].[hash].[ext]', // 拆分js到模块文件夹 // chunkFileNames: (chunkInfo) => { //     const facadeModuleId = chunkInfo.facadeModuleId ? chunkInfo.facadeModuleId.split('/') : []; //     const fileName = facadeModuleId[facadeModuleId.length - 2] || '[name]'; //     return `js/${fileName}/[name].[hash].js`; // },
        },
      },
    },
    plugins: [
      vue(),
      AutoImport({
        resolvers: [ElementPlusResolver()],
        imports: ['vue', 'vue-router', 'pinia'],
        dts: 'src/auto-imports.d.ts',
      }),
      Components({
        resolvers: [ElementPlusResolver()],
        dts: 'src/components.d.ts',
      }),
      requireTransform({
        fileRegex: /.ts$|.tsx$|.vue$/,
      }),
      // 构建产物预压缩：gzip + brotli，部署时由静态服务器直接返回，省去运行时压缩开销。
      // 必须一个实例跑两算法：插件的选项名是 algorithms（复数），旧写法传 algorithm
      // 会被忽略，两个实例各自把两种算法都跑一遍 —— 每文件压 4 遍 + 重复 emit 警告。
      compression({ algorithms: ['gzip', 'brotliCompress'], threshold: 1024 }),
      // 体积可视化：仅 ANALYZE=true pnpm build 时生成 dist/stats.html
      process.env.ANALYZE === 'true' &&
        visualizer({ filename: 'stats.html', gzipSize: true, brotliSize: true }),
    ].filter(Boolean),
  });
};
