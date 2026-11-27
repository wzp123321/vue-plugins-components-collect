// 必须最先执行：关闭 three 0.173 的默认色彩管理，恢复升级前的配色观感（详见文件内注释）
import './three-compat';
import { createApp } from 'vue';
import App from './App.vue';
import { createPinia } from 'pinia';
import router from './router/index';

// vxe-table 全站只有 excel-data-entry-vxe 一处在用，其注册（含 577KB 样式）下沉到该页面，
// 避免首屏加载 1.2MB 表格套件。详见 excel-data-entry-vxe.vue 的 vxe 注册段。

import 'element-plus/dist/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import './assets/css/common.less';
import './assets/style/global.less';
import './assets/style/dark-theme.css';
import './assets/style/ai-theme.less';
// 双模通用组件皮肤（el-menu / el-card / el-table / el-input / el-button 等），暗色亮色共用同一份
import './assets/style/components-theme.css';
// 三套 BI 录入台（vxe / vtable-sheet / Univer）共用的色板与页面骨架
import './assets/style/bi-entry.less';
// iconfont symbol 注入（window._iconfont_svg_string_*），供 <svg><use> 使用
import './assets/iconfont-symbol.js';

import { registerDirectives } from './directives';
import registerGlobalComponents from './components/index';

const app = createApp(App);
registerGlobalComponents(app);
registerDirectives(app);

app.use(createPinia()).use(router).mount('#app');
