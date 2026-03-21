# Figma to Cocos Prefab

一个 Figma 插件，用于将 Figma 设计稿转换为 Cocos Creator 预制体格式。

## 功能特性

- ✅ 支持 Frame 和组件导出
- ✅ 自动识别文本节点并转换为 Label 组件
- ✅ 自动识别图片和形状并转换为 Sprite 组件
- ✅ **虚拟图片绑定** - 导出时自动生成 .meta 文件，图片放入 Cocos 后自动关联
- ✅ 支持按钮识别（通过命名约定）
- ✅ 保持节点层级结构
- ✅ 正确的坐标转换（Figma 左上角原点 → Cocos 中心原点）
- ✅ 完善的错误处理

## 安装和使用

### 1. 安装依赖

```bash
npm install
```

### 2. 编译 TypeScript

```bash
npm run build
```

或者使用 watch 模式自动编译：

```bash
npm run watch
```

### 3. 在 Figma 中加载插件

1. 打开 Figma Desktop 应用
2. 进入 `Plugins` → `Development` → `Import plugin from manifest...`
3. 选择项目根目录下的 `manifest.json` 文件
4. 插件加载后，选择要导出的 Frame 或组件
5. 运行插件并点击"导出为 Cocos 预制体"

## 项目结构

```
.
├── manifest.json      # Figma 插件配置文件
├── code.ts           # 插件主逻辑（TypeScript）
├── code.js           # 编译后的 JavaScript（运行 npm run build 后生成）
├── ui.html           # 插件 UI 界面
├── package.json      # Node.js 依赖配置
├── tsconfig.json     # TypeScript 编译配置
└── README.md         # 项目说明文档
```

## 开发说明

### 支持的节点类型

- **TEXT**: 转换为 `cc.Label` 组件
- **RECTANGLE/ELLIPSE/VECTOR**: 转换为 `cc.Sprite` 组件
- **FRAME/COMPONENT**: 作为容器节点

### 按钮识别

通过节点名称识别按钮：
- 名称包含 "button" 或 "btn"（不区分大小写）的节点会自动添加 `cc.Button` 组件

### 坐标系统转换

- **Figma**: 左上角为原点 (0, 0)，Y 轴向下
- **Cocos**: 中心为原点，Y 轴向上

插件会自动处理坐标转换。

## 虚拟图片绑定（新功能）

插件现在支持**虚拟图片绑定**功能，让您导出的图片能自动与预制体关联：

### 使用步骤

1. **导出图片绑定包**
   - 在 Figma 中选择包含图片的设计稿
   - 点击"导出图片包(含绑定)"按钮
   - 插件将下载图片文件 + `.meta` 文件 + 说明文档

2. **放置到 Cocos 项目**
   ```
   将下载的文件复制到：
   ├── assets/sprites/      ← 放置 .png 和 .png.meta 文件
   └── assets/prefabs/      ← 放置 .prefab 文件
   ```

3. **自动绑定**
   - Cocos Creator 会自动读取 `.meta` 文件中的 UUID
   - 预制体中的 Sprite 组件将自动显示对应的图片
   - 无需手动重新关联资源！

### 技术原理

- 使用 Figma 的 `imageHash` 生成**确定性 UUID**
- 相同图片在多次导出时保持相同的 UUID
- `.meta` 文件预先定义了资源的 UUID，Cocos 导入时直接使用

## 已知限制

1. ~~图片资源目前只生成 UUID 引用，实际图片文件需要手动导入到 Cocos Creator~~ ✅ 已解决（通过虚拟绑定功能）
2. 字体资源需要手动配置
3. 部分 Figma 特性（如自动布局、约束、效果等）尚未完全支持
4. 嵌套组件实例需要进一步处理

## 贡献

欢迎提交 Issue 和 Pull Request！

## 许可证

MIT
