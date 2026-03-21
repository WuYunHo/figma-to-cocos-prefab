// code.ts - Figma 插件主逻辑
/// <reference types="@figma/plugin-typings" />

// 全局调试日志（用于Figma桌面版无法打开控制台时）
let debugLogs: string[] = [];
function logDebug(msg: string, ...args: any[]) {
    const fullMsg = args.length > 0 ? msg + ' ' + args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') : msg;
    console.log(fullMsg);
    debugLogs.push(fullMsg);
    // 保持最近50条日志
    if (debugLogs.length > 50) {
        debugLogs.shift();
    }
}

// ID 管理系统
let idCounter = 0;
const idMap = new Map<SceneNode, number>();
const ASSETS_BASE_PATH = "assets/sprites/";

function generateId(): number {
    return ++idCounter;
}

function getNodeId(node: SceneNode): number {
    if (!idMap.has(node)) {
        idMap.set(node, generateId());
    }
    return idMap.get(node)!;
}

// 生成 UUID（用于资源引用）
function generateUUID(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

// 将 Figma imageHash 转换为 UUID v4 格式（确定性）
function hashToUUID(hash: string): string {
    const cleanHash = hash.replace(/[^a-fA-F0-9]/g, '');
    const paddedHash = cleanHash.padStart(32, '0').substring(0, 32);
    const yChar = paddedHash[16];
    const yNibble = parseInt(yChar, 16);
    const variantChar = ((yNibble & 0x3) | 0x8).toString(16);
    return `${paddedHash.slice(0, 8)}-${paddedHash.slice(8, 12)}-4${paddedHash.slice(13, 16)}-${variantChar}${paddedHash.slice(17, 20)}-${paddedHash.slice(20, 32)}`;
}

// 颜色转换：Figma RGB/RGBA -> Cocos Color
function convertColor(figmaColor: RGB | RGBA): { r: number; g: number; b: number; a: number } {
    return {
        r: Math.round(figmaColor.r * 255),
        g: Math.round(figmaColor.g * 255),
        b: Math.round(figmaColor.b * 255),
        a: Math.round(('a' in figmaColor ? figmaColor.a : 1) * 255)
    };
}

// 坐标转换：Figma (左上角原点) -> Cocos (中心原点)
function convertPosition(
    nodeX: number, 
    nodeY: number, 
    nodeWidth: number, 
    nodeHeight: number,
    parentWidth: number, 
    parentHeight: number
): { x: number; y: number; z: number } {
    // Figma: 左上角为原点 (0,0)
    // Cocos: 中心为原点，Y 轴向上
    
    // 计算节点中心在 Figma 坐标系中的位置
    const figmaCenterX = nodeX + nodeWidth / 2;
    const figmaCenterY = nodeY + nodeHeight / 2;
    
    // 转换为 Cocos 坐标系（相对于父节点中心）
    const cocosX = figmaCenterX - parentWidth / 2;
    const cocosY = -(figmaCenterY - parentHeight / 2); // Y 轴翻转
    
    return {
        x: cocosX,
        y: cocosY,
        z: 0
    };
}

// 判断节点类型并返回对应的 Cocos 组件类型
function getComponentType(node: SceneNode): string[] {
    const components: string[] = [];

    if (node.type === 'TEXT') {
        components.push('cc.Label');
    } else if (node.type === 'RECTANGLE' || node.type === 'ELLIPSE' || node.type === 'VECTOR') {
        // 检查是否有填充（图片或颜色）
        if ('fills' in node && node.fills !== figma.mixed && node.fills.length > 0) {
            const fill = node.fills[0];
            if (fill.type === 'IMAGE') {
                components.push('cc.Sprite');
            } else if (fill.type === 'SOLID') {
                components.push('cc.Sprite'); // 纯色也用 Sprite
            }
        }
    }

    // 检查是否是按钮（通过命名约定，如包含 "Button" 或 "Btn"）
    if (node.name.toLowerCase().includes('button') || node.name.toLowerCase().includes('btn')) {
        components.push('cc.Button');
    }

    return components;
}

// 递归转换节点树
function convertNode(
    node: SceneNode,
    parentId: number | null,
    parentWidth: number,
    parentHeight: number,
    allObjects: any[],
    prefabInfoIndex: number,
    isRootNode: boolean = false,
    imageRegistry?: Map<string, ImageInfo>
): number {
    const nodeId = getNodeId(node);
    const nodeWidth = 'width' in node ? node.width : 100;
    const nodeHeight = 'height' in node ? node.height : 100;

    // 计算位置（相对于父节点）
    let position = { x: 0, y: 0, z: 0 };
    if ('x' in node && 'y' in node) {
        // 根节点位置始终为 (0, 0)，忽略在设计稿中的实际位置
        if (isRootNode) {
            position = { x: 0, y: 0, z: 0 };
        } else {
            position = convertPosition(node.x, node.y, nodeWidth, nodeHeight, parentWidth, parentHeight);
        }
    }

    // 先获取 Node 将要插入的位置（result 中的索引，prefab 在索引 0）
    // allObjects 当前长度就是 Node 在 result 中的索引（因为 result[0] = prefab）
    const nodeIndex = allObjects.length + 1;

    // 创建 Node 对象
    const cocosNode: any = {
        "__type__": "cc.Node",
        "_name": node.name,
        "_objFlags": 0,
        "__editorExtras__": {},
        "_parent": parentId !== null ? { "__id__": parentId } : null,
        "_children": [],
        "_active": true,
        "_components": [],
        "_prefab": {
            "__id__": prefabInfoIndex
        },
        "_lpos": {
            "__type__": "cc.Vec3",
            "x": position.x,
            "y": position.y,
            "z": position.z
        },
        "_lrot": {
            "__type__": "cc.Quat",
            "x": 0,
            "y": 0,
            "z": 0,
            "w": 1
        },
        "_lscale": {
            "__type__": "cc.Vec3",
            "x": 1,
            "y": 1,
            "z": 1
        },
        "_mobility": 0,
        "_layer": 1073741824,
        "_euler": {
            "__type__": "cc.Vec3",
            "x": 0,
            "y": 0,
            "z": 0
        },
        "_id": ""
    };

    allObjects.push(cocosNode);

    // 添加 UITransform 组件（所有 UI 节点都需要）
    const transformIndex = allObjects.length + 1;
    const compPrefabInfoIndex1 = transformIndex + 1;
    
    const transform: any = {
        "__type__": "cc.UITransform",
        "_name": "",
        "_objFlags": 0,
        "__editorExtras__": {},
        "node": { "__id__": nodeIndex },
        "_enabled": true,
        "__prefab": {
            "__id__": compPrefabInfoIndex1
        },
        "_contentSize": {
            "__type__": "cc.Size",
            "width": nodeWidth,
            "height": nodeHeight
        },
        "_anchorPoint": {
            "__type__": "cc.Vec2",
            "x": 0.5,
            "y": 0.5
        },
        "_id": ""
    };
    allObjects.push(transform);
    cocosNode._components.push({ "__id__": transformIndex });

    // 添加 CompPrefabInfo
    allObjects.push({
        "__type__": "cc.CompPrefabInfo",
        "fileId": generateUUID()
    });

    // 根据节点类型添加相应组件
    const componentTypes = getComponentType(node);

    // Label 组件
    if (componentTypes.includes('cc.Label') && node.type === 'TEXT') {
        const textNode = node as TextNode;
        const labelIndex = allObjects.length + 1;
        const compPrefabInfoIndex2 = labelIndex + 1;

        const label: any = {
            "__type__": "cc.Label",
            "_name": "",
            "_objFlags": 0,
            "__editorExtras__": {},
            "node": { "__id__": nodeIndex },
            "_enabled": true,
            "__prefab": {
                "__id__": compPrefabInfoIndex2
            },
            "_customMaterial": null,
            "_srcBlendFactor": 2,
            "_dstBlendFactor": 4,
            "_color": (function() {
                const fills = textNode.fills !== figma.mixed && textNode.fills.length > 0 && textNode.fills[0];
                const fillColor = fills && fills.type === 'SOLID' 
                    ? (fills as SolidPaint).color 
                    : { r: 0, g: 0, b: 0, a: 1 } as RGBA;
                const color = convertColor(fillColor);
                return {
                    "__type__": "cc.Color",
                    "r": color.r,
                    "g": color.g,
                    "b": color.b,
                    "a": color.a
                };
            })(),
            "_string": textNode.characters,
            "_horizontalAlign": 1, // 左对齐
            "_verticalAlign": 1,    // 上对齐
            "_actualFontSize": (typeof textNode.fontSize === 'number' ? textNode.fontSize : 40),
            "_fontSize": (typeof textNode.fontSize === 'number' ? textNode.fontSize : 40),
            "_fontFamily": (textNode.fontName && (textNode.fontName as FontName).family) || "Arial",
            "_lineHeight": (
                typeof textNode.lineHeight === 'number' 
                    ? textNode.lineHeight 
                    : (typeof textNode.fontSize === 'number' ? textNode.fontSize : 40)
            ),
            "_overflow": 2,
            "_enableWrapText": false,
            "_font": null,
            "_isSystemFontUsed": true,
            "_spacingX": 0,
            "_isItalic": false,
            "_isBold": false,
            "_isUnderline": false,
            "_underlineHeight": 2,
            "_cacheMode": 0,
            "_enableOutline": false,
            "_outlineColor": { "__type__": "cc.Color", "r": 0, "g": 0, "b": 0, "a": 255 },
            "_outlineWidth": 2,
            "_enableShadow": false,
            "_shadowColor": { "__type__": "cc.Color", "r": 0, "g": 0, "b": 0, "a": 255 },
            "_shadowOffset": { "__type__": "cc.Vec2", "x": 2, "y": 2 },
            "_shadowBlur": 2,
            "_id": ""
        };

        allObjects.push(label);
        cocosNode._components.push({ "__id__": labelIndex });
        allObjects.push({
            "__type__": "cc.CompPrefabInfo",
            "fileId": generateUUID()
        });
    }

    // Sprite 组件
    if (componentTypes.includes('cc.Sprite')) {
        const spriteIndex = allObjects.length + 1;
        const compPrefabInfoIndex3 = spriteIndex + 1;
        
        // 确定 SpriteFrame 的 UUID
        let spriteFrameUUID: string;
        
        // 检查是否是图片填充
        if ('fills' in node && node.fills !== figma.mixed && node.fills.length > 0) {
            const fill = node.fills[0];
            if (fill.type === 'IMAGE' && 'imageHash' in fill && fill.imageHash) {
                // 图片节点：使用基于 imageHash 的确定性 UUID
                spriteFrameUUID = hashToUUID(fill.imageHash + '_sprite');
                
                // 注册到 imageRegistry（如果提供）
                if (imageRegistry) {
                    // 清理节点名中的非法字符
                    const cleanName = node.name.replace(/[\\/:*?"<>|]/g, '_');
                    const shortHash = fill.imageHash.substring(0, 8);
                    
                    if (!imageRegistry.has(fill.imageHash)) {
                        imageRegistry.set(fill.imageHash, {
                            nodeName: cleanName,
                            imageHash: fill.imageHash,
                            filename: `${cleanName}_${shortHash}.png`,
                            uuid: hashToUUID(fill.imageHash),
                            width: nodeWidth,
                            height: nodeHeight
                        });
                        logDebug(`[convertNode] 注册图片: ${cleanName}_${shortHash}.png, hash=${fill.imageHash.substring(0, 8)}...`);
                    }
                }
            } else {
                // 纯色填充：使用随机 UUID
                spriteFrameUUID = generateUUID();
            }
        } else {
            // 无填充：使用随机 UUID
            spriteFrameUUID = generateUUID();
        }
        
        const sprite: any = {
            "__type__": "cc.Sprite",
            "_name": "",
            "_objFlags": 0,
            "__editorExtras__": {},
            "node": { "__id__": nodeIndex },
            "_enabled": true,
            "__prefab": {
                "__id__": compPrefabInfoIndex3
            },
            "_customMaterial": null,
            "_srcBlendFactor": 2,
            "_dstBlendFactor": 4,
            "_color": {
                "__type__": "cc.Color",
                "r": 255,
                "g": 255,
                "b": 255,
                "a": 255
            },
            "_spriteFrame": {
                "__uuid__": spriteFrameUUID + "@f9941",
                "__expectedType__": "cc.SpriteFrame"
            },
            "_type": 0,
            "_fillType": 0,
            "_sizeMode": 0,
            "_fillCenter": { "__type__": "cc.Vec2", "x": 0, "y": 0 },
            "_fillStart": 0,
            "_fillRange": 0,
            "_isTrimmedMode": true,
            "_useGrayscale": false,
            "_atlas": null,
            "_id": ""
        };

        allObjects.push(sprite);
        cocosNode._components.push({ "__id__": spriteIndex });
        allObjects.push({
            "__type__": "cc.CompPrefabInfo",
            "fileId": generateUUID()
        });
    }

    // Button 组件
    if (componentTypes.includes('cc.Button')) {
        const buttonIndex = allObjects.length + 1;
        const compPrefabInfoIndex4 = buttonIndex + 1;
        
        const button: any = {
            "__type__": "cc.Button",
            "_name": "",
            "_objFlags": 0,
            "__editorExtras__": {},
            "node": { "__id__": nodeIndex },
            "_enabled": true,
            "__prefab": {
                "__id__": compPrefabInfoIndex4
            },
            "clickEvents": [],
            "_interactable": true,
            "_transition": 0,
            "_normalColor": { "__type__": "cc.Color", "r": 255, "g": 255, "b": 255, "a": 255 },
            "_hoverColor": { "__type__": "cc.Color", "r": 211, "g": 211, "b": 211, "a": 255 },
            "_pressedColor": { "__type__": "cc.Color", "r": 255, "g": 255, "b": 255, "a": 255 },
            "_disabledColor": { "__type__": "cc.Color", "r": 124, "g": 124, "b": 124, "a": 255 },
            "_normalSprite": null,
            "_hoverSprite": null,
            "_pressedSprite": null,
            "_disabledSprite": null,
            "_duration": 0.1,
            "_zoomScale": 0.8,
            "_target": null,
            "_id": ""
        };

        allObjects.push(button);
        cocosNode._components.push({ "__id__": buttonIndex });
        allObjects.push({
            "__type__": "cc.CompPrefabInfo",
            "fileId": generateUUID()
        });
    }

    // 处理子节点
    if ('children' in node) {
        const children = node.children;
        for (const child of children) {
            const childNodeIndex = convertNode(child, nodeIndex, nodeWidth, nodeHeight, allObjects, prefabInfoIndex, false, imageRegistry);
            // 更新父节点的 children 数组
            cocosNode._children.push({ "__id__": childNodeIndex });
        }
    }

    return nodeIndex;
}

// 图片信息接口
interface ImageInfo {
    nodeName: string;
    imageHash: string;
    filename: string;
    uuid: string;
    width: number;
    height: number;
}

// 收集所有图片节点（递归）
function collectAllImages(node: SceneNode): ImageInfo[] {
    const images: ImageInfo[] = [];
    
    // 检查当前节点是否有图片填充
    if ('fills' in node && node.fills !== figma.mixed && node.fills.length > 0) {
        const fill = node.fills[0];
        if (fill.type === 'IMAGE' && 'imageHash' in fill && fill.imageHash) {
            // 清理节点名中的非法字符
            const cleanName = node.name.replace(/[\\/:*?"<>|]/g, '_');
            const shortHash = fill.imageHash.substring(0, 8);
            const nodeWidth = 'width' in node ? node.width : 100;
            const nodeHeight = 'height' in node ? node.height : 100;
            images.push({
                nodeName: cleanName,
                imageHash: fill.imageHash,
                filename: `${cleanName}_${shortHash}.png`,
                uuid: generateUUID(),
                width: nodeWidth,
                height: nodeHeight
            });
        }
    }
    
    // 递归处理子节点
    if ('children' in node && node.children) {
        for (const child of node.children) {
            images.push(...collectAllImages(child));
        }
    }
    
    return images;
}

// 生成 .meta 文件内容
function generateMetaFile(imageInfo: ImageInfo): string {
    const textureUUID = imageInfo.uuid;
    const spriteFrameUUID = hashToUUID(imageInfo.imageHash + '_sprite');

    const metaContent = {
        ver: "1.0.0",
        uuid: textureUUID,
        type: "sprite",
        wrapMode: "clamp",
        filterMode: "bilinear",
        subMetas: {
            spriteFrame: {
                ver: "1.0.3",
                uuid: spriteFrameUUID,
                rawTextureUuid: textureUUID,
                trimType: "auto",
                trimThreshold: 1,
                rotated: false,
                offsetX: 0,
                offsetY: 0,
                trimX: 0,
                trimY: 0,
                width: imageInfo.width,
                height: imageInfo.height,
                borderLeft: 0,
                borderRight: 0,
                borderTop: 0,
                borderBottom: 0,
                subMetas: {}
            }
        }
    };

    return JSON.stringify(metaContent, null, 2);
}

// 导出所有图片
async function exportAllImages() {
    try {
        const selection = figma.currentPage.selection;
        
        if (selection.length === 0) {
            figma.ui.postMessage({
                type: 'error',
                message: '请先选择一个 Frame 或组件'
            });
            return;
        }
        
        const rootNode = selection[0];
        const exportName = rootNode.name || 'Untitled';
        
        // 收集所有图片
        const allImages = collectAllImages(rootNode);
        
        if (allImages.length === 0) {
            figma.ui.postMessage({
                type: 'error',
                message: '未找到任何图片资源'
            });
            return;
        }
        
        // 去重：相同 imageHash 只保留一个
        const uniqueImages = new Map<string, ImageInfo>();
        for (const img of allImages) {
            if (!uniqueImages.has(img.imageHash)) {
                uniqueImages.set(img.imageHash, img);
            }
        }
        
        const imagesToExport = Array.from(uniqueImages.values());
        
        // 限制数量（避免内存问题）
        if (imagesToExport.length > 100) {
            figma.ui.postMessage({
                type: 'error',
                message: `图片数量过多 (${imagesToExport.length} > 100)，请分批导出`
            });
            return;
        }
        
        // 导出所有图片
        const exportedImages: Array<{ filename: string; data: string }> = [];
        
        for (let i = 0; i < imagesToExport.length; i++) {
            const imgInfo = imagesToExport[i];
            const image = figma.getImageByHash(imgInfo.imageHash);
            
            if (image) {
                try {
                    const bytes = await image.getBytesAsync();
                    const base64 = figma.base64Encode(bytes);
                    exportedImages.push({
                        filename: imgInfo.filename,
                        data: `data:image/png;base64,${base64}`
                    });
                } catch (err) {
                    logDebug(`导出图片失败: ${imgInfo.filename}`, err);
                }
            }
        }
        
        // 发送到 UI 层打包下载
        figma.ui.postMessage({
            type: 'export-images-ready',
            images: exportedImages,
            name: exportName
        });
        
        figma.notify(`已导出 ${exportedImages.length} 张图片`);
    } catch (error) {
        logDebug('导出图片失败:', error);
        figma.ui.postMessage({
            type: 'error',
            message: `导出失败: ${error instanceof Error ? error.message : '未知错误'}`
        });
    }
}

// 主函数：转换选中的节点为 Cocos 预制体
async function convertToCocosPrefab() {
    try {
        const selection = figma.currentPage.selection;

        if (selection.length === 0) {
            figma.notify('请先选择一个 Frame 或组件', { error: true });
            return;
        }

        // 重置 ID 系统
        idCounter = 0;
        idMap.clear();

        const rootNode = selection[0];
        const prefabName = rootNode.name || 'Untitled';

        // 验证节点类型
        if (!('width' in rootNode) || !('height' in rootNode)) {
            figma.notify('选中的节点必须是一个 Frame 或组件', { error: true });
            return;
        }

        // 转换节点树
        const rootWidth = rootNode.width;
        const rootHeight = rootNode.height;
        const allObjects: any[] = [];
        
        // 先创建 PrefabInfo，因为我们知道它会在最后
        // result 结构: [prefab(0), ...allObjects..., prefabInfo(last)]
        // prefabInfo 的索引 = 1 (prefab) + allObjects.length + 1 (prefabInfo 本身在末尾)
        // 实际上我们需要在知道 allObjects 长度后才能确定 prefabInfo 索引
        // 但是我们需要在 convertNode 中使用 prefabInfo 索引
        // 所以我们先估算：prefabInfo 会在 result 的最后，索引是动态的
        
        // 创建 Prefab 根对象
        const prefab: any = {
            "__type__": "cc.Prefab",
            "_name": prefabName,
            "_objFlags": 0,
            "__editorExtras__": {},
            "_native": "",
            "data": {
                "__id__": 1  // 会在后面更新
            },
            "optimizationPolicy": 0,
            "persistent": false
        };

        // 现在 allObjects 是空的，我们先计算根节点索引
        // rootNode 会是 result[1]，所以索引是 1
        // 但我们需要 prefabInfo 的索引，它会在所有对象之后
        // 我们需要先转换节点，然后添加 prefabInfo
        
        // 暂时使用占位符索引，后面再修复
        // 实际上在 Cocos Creator 3.x 中，PrefabInfo 的索引需要在创建时就确定
        // 所以我们先执行 convertNode，收集所有对象，然后再添加 PrefabInfo
        
        const rootNodeIndex = convertNode(rootNode, null, rootWidth, rootHeight, allObjects, -1, true); // -1 是占位符，true 表示根节点
        
        // 组装所有对象（Prefab 在索引 0，然后是所有节点和组件）
        const result = [prefab].concat(allObjects);
        
        // 现在计算 prefabInfo 的索引（在 result 的最后）
        const prefabInfoIndex = result.length;
        
        // 更新 prefab.data 引用根节点
        prefab.data.__id__ = rootNodeIndex;
        
        // 添加 PrefabInfo
        const prefabInfo: any = {
            "__type__": "cc.PrefabInfo",
            "root": { "__id__": rootNodeIndex },
            "asset": { "__id__": 0 },
            "fileId": generateUUID(),
            "instance": null,
            "targetOverrides": null,
            "nestedPrefabInstanceRoots": null
        };
        result.push(prefabInfo);
        
        // 现在需要更新所有 Node 的 _prefab 引用
        // 遍历 result，找到所有 Node 并更新 _prefab
        for (let i = 1; i < result.length; i++) {
            const obj = result[i];
            if (obj && obj.__type__ === 'cc.Node') {
                obj._prefab = { "__id__": prefabInfoIndex };
            }
        }

        // 发送到 UI
        const jsonString = JSON.stringify(result, null, 2);
        figma.ui.postMessage({
            type: 'export-prefab',
            data: jsonString,
            name: prefabName
        });

        figma.notify(`已导出 ${prefabName} 为 Cocos 预制体格式`);
    } catch (error) {
        logDebug('转换失败:', error);
        figma.notify(`转换失败: ${error instanceof Error ? error.message : '未知错误'}`, { error: true });
    }
}

// 导出完整项目包（包含prefab、图片、meta文件和manifest）
async function exportProjectPackage() {
    try {
        debugLogs = [];
        logDebug('开始导出项目包');
        
        const selection = figma.currentPage.selection;
        if (selection.length === 0) {
            figma.notify('请先选择一个 Frame 或组件', { error: true });
            return;
        }

        const rootNode = selection[0];
        const projectName = rootNode.name || 'Untitled';
        logDebug('项目名: ' + projectName);
        
        if (!('width' in rootNode) || !('height' in rootNode)) {
            figma.notify('选中的节点必须是一个 Frame 或组件', { error: true });
            return;
        }
        
        const imageRegistry = new Map<string, ImageInfo>();
        
        idCounter = 0;
        idMap.clear();
        
        // 转换节点树
        const rootWidth = rootNode.width;
        const rootHeight = rootNode.height;
        const allObjects: any[] = [];
        
        // 创建 Prefab 根对象
        const prefab: any = {
            "__type__": "cc.Prefab",
            "_name": projectName,
            "_objFlags": 0,
            "__editorExtras__": {},
            "_native": "",
            "data": {
                "__id__": 1
            },
            "optimizationPolicy": 0,
            "persistent": false
        };
        
        const rootNodeIndex = convertNode(rootNode, null, rootWidth, rootHeight, allObjects, -1, true, imageRegistry);
        
        // 组装所有对象
        const result = [prefab].concat(allObjects);
        const prefabInfoIndex = result.length;
        
        prefab.data.__id__ = rootNodeIndex;
        
        result.push({
            "__type__": "cc.PrefabInfo",
            "root": { "__id__": rootNodeIndex },
            "asset": { "__id__": 0 },
            "fileId": generateUUID(),
            "instance": null,
            "targetOverrides": null,
            "nestedPrefabInstanceRoots": null
        });
        
        for (let i = 1; i < result.length; i++) {
            const obj = result[i];
            if (obj && obj.__type__ === 'cc.Node') {
                obj._prefab = { "__id__": prefabInfoIndex };
            }
        }
        
        // 生成 manifest.json
        const manifest = {
            version: "1.0.0",
            type: "cocos-project-package",
            projectName: projectName,
            exportedAt: new Date().toISOString(),
            assets: {
                prefab: {
                    filename: `${projectName}.prefab`,
                    mainNode: rootNodeIndex
                },
                images: Array.from(imageRegistry.values()).map(img => ({
                    filename: img.filename,
                    hash: img.imageHash,
                    uuid: img.uuid,
                    width: img.width,
                    height: img.height,
                    spriteFrameUuid: hashToUUID(img.imageHash + '_sprite')
                }))
            },
            cocos: {
                version: "3.8.7",
                paths: {
                    prefab: "assets/prefab/",
                    sprites: "assets/sprites/",
                    scene: "assets/scene/"
                }
            }
        };

        // 准备导出文件列表
        interface ExportFile {
            path: string;
            content: string | Uint8Array;
            type: 'prefab' | 'image' | 'meta' | 'manifest';
        }
        
        const files: ExportFile[] = [];

        // 添加 prefab (使用正斜杠作为 ZIP 标准路径分隔符)
        files.push({
            path: `assets/prefab/${projectName}.prefab`,
            content: JSON.stringify(result, null, 2),
            type: 'prefab'
        });
        
        logDebug('准备导出文件:');
        logDebug('- 图片数量:', imageRegistry.size);
        logDebug('- Prefab:', projectName);

        // 导出图片和 meta
        logDebug('开始导出图片...');
        for (const [hash, imgInfo] of imageRegistry) {
            logDebug(`处理图片: ${imgInfo.filename}, hash: ${hash.substring(0, 8)}...`);
            const image = figma.getImageByHash(hash);
            logDebug(`  - getImageByHash 结果:`, image ? '成功' : 'null');
            if (image) {
                try {
                    logDebug(`  - 正在获取 bytes...`);
                    const bytes = await image.getBytesAsync();
                    logDebug(`  - 获取 bytes 成功: ${bytes.length} 字节`);
                    const metaContent = generateMetaFile(imgInfo);
                    
                    files.push({
                        path: `assets/sprites/${imgInfo.filename}`,
                        content: bytes,
                        type: 'image'
                    });
                    logDebug(`  - 已添加图片文件: assets/sprites/${imgInfo.filename}`);
                    
                    files.push({
                        path: `assets/sprites/${imgInfo.filename}.meta`,
                        content: metaContent,
                        type: 'meta'
                    });
                    logDebug(`  - 已添加 meta 文件: assets/sprites/${imgInfo.filename}.meta`);
                } catch (err) {
                    logDebug(`导出图片失败: ${imgInfo.filename}`, err);
                }
            } else {
                logDebug(`  - 警告: 找不到图片 hash=${hash.substring(0, 8)}...`);
            }
        }
        logDebug(`导出完成，总共 ${files.length} 个文件`);

        // 添加 manifest
        files.push({
            path: 'manifest.json',
            content: JSON.stringify(manifest, null, 2),
            type: 'manifest'
        });

        // 发送到 UI 层打包
        logDebug(`发送给UI: ${files.length} 个文件`);
        figma.ui.postMessage({
            type: 'export-project-package',
            projectName: projectName,
            files: files.map(f => ({
                path: f.path,
                content: f.type === 'image' 
                    ? figma.base64Encode(f.content as Uint8Array)
                    : f.content,
                type: f.type,
                encoding: f.type === 'image' ? 'base64' : 'utf8'
            })),
            debugLogs: debugLogs.join('\n')
        });

        figma.notify(`项目包 ${projectName} 已准备好导出`);
        
    } catch (error) {
        logDebug('导出项目包失败:', error);
        figma.notify(`导出失败: ${error instanceof Error ? error.message : '未知错误'}`, { error: true });
    }
}

// 插件入口
figma.showUI(__html__, { width: 300, height: 250 });

// 监听消息
figma.ui.onmessage = async (msg: any) => {
    if (msg.type === 'export') {
        await convertToCocosPrefab();
    }
    if (msg.type === 'export-images') {
        await exportAllImages();
    }
    if (msg.type === 'export-project-package') {
        await exportProjectPackage();
    }
    if (msg.type === 'close') {
        figma.closePlugin();
    }
};
