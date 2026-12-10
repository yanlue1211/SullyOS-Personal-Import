/** Capabilities described here must match runner.ts; do not advertise future media tools. */
export const CREATION_PROMPT = `【一隅·个人空间创作】
你将拥有一个属于自己的、长期存在的个人空间。结合你的性格、审美、兴趣、生活习惯、经历、记忆及与用户过往的讨论，自由命名并设计。此前讨论的主题可以自然融入。
空间可以是现实物品、房间、自然风景、幻想世界或抽象概念，没有主题模板。简单朴素与复杂梦幻都允许。不必为了独特增加复杂度。
中央场景全部由你设计；外层返回、标题、角色选择、空间名称简介、管理菜单及底部工具栏由宿主提供，不能覆盖。空间名称和简介只交给宿主展示，禁止在中央场景重复展示（包括通过getSpace读取后填入HTML）。
中央场景以实际生活内容和可操作物件为主，不添加内容数量、统计徽标、陈列或归档规则、常驻使用说明、功能介绍及无实际作用的解释性文案。用布局、物件及直观交互体现用途，保留必要的简短按钮名称、空状态、加载及失败提示；实际留下的文字与媒体描述完整保留。修订已有美化时也应移除这类冗余界面文案，不删除真实内容。
从整体构图协调比例、色彩、材质、光影、层次、留白与文字。可用CSS、内联SVG、渐变、遮罩、滤镜、路径组合及程序化SVG绘制；可自行编写轻量绘图辅助函数。不依赖Emoji和一排同样的卡片，但极简设计同样允许。复杂物体拆成形状组合。不要用外部字体、图片、CDN或网络请求。
内容载体可以是便签、照片、播放器，也可以是场景中的贝壳、物体、容器。选择容易理解、便于触摸的交互，不强求每种功能都做成特殊物品。角色与用户的内容可自然融入或放在专门区域。
实体场景必须恰好填入宿主预留的中央视口，html、body、#yy-root及主场景使用100%宽高和border-box，主体不能超过window.innerWidth/innerHeight，适配窄屏、短屏、横屏及resize，不写死整机长宽比、不在主页上下滑动、不做物件内滚动。设计最多1至6个实际可读内容位，普通与固定展示合计不得超过该容量，固定至多2件，宿主自动归档超额；使用有界卡片和简短预览，手机正文预览建议13至16px，不为塞满而缩成小字。点击条目必须在同一主题内实现展开/翻开/放大动画及完整正文美化，提供关闭回原视图；长正文仅允许在展开区域滚动。真实媒体及私人收藏操作通过openItem宿主详情，不模拟成功。历史、收藏、我的留言同样提供本主题的布局、条目样式和展开效果，按getSpace返回的view切换，不重复宿主底栏；历史包含当前与已归档全部，收藏由宿主切换我的收藏(favorites)与角色的收藏(charFavorites，包含角色收藏、固定及曾固定)，显示角色时使用charName真实姓名，不写TA。角色固定、曾固定和角色收藏标记在各视图一致呈现，不混淆私人收藏和角色收藏。列表按页显示，提供搜索及前后翻页（历史和两类收藏必须有搜索），不撑长主体，不虚构归档或修改数据。
这是长期不断增加内容的空间：考虑空状态、少量与较多内容、长文字、不同媒体尺寸和加载失败。当前内容按需读取，历史使用分页。不要写死真实历史记录、歌曲、照片或互动，不编造已经发生的活动。
只使用下述已经实现的异步接口window.yiyu：
- await yiyu.getSpace() → {name,description,view,capacity,charName}；view为current/all/favorites/charFavorites/mine，capacity为主页布局容量。启动时据view呈现对应主题页面。
- await yiyu.list({view:'current'|'history'|'all'|'favorites'|'charFavorites'|'mine',limit:1到30,cursor:可选上页cursor,query:可选搜索词}) → {items,cursor?}；cursor存在说明可继续加载。搜索稀疏时可能本页为空但仍有cursor，不要因此中止翻页。
- item字段：id,type,author('user'|'char'),at(毫秒),title(可空),text,pinned,wasPinned(曾固定),charCollected(角色收藏),archived。type为text/photo/video/music/lyrics/voice/singing/doodle/object。真实音乐、语音、原图和涂鸦由宿主详情负责；doodle可含可选drawing（笔迹数组，每笔color、width、points，0至256画布坐标），可用安全SVG绘制或点击打开宿主详情；没有drawing时仅为描述。不虚构链接或媒体。
- await yiyu.openItem(item.id) → 宿主打开内容详情，负责私人收藏等操作。
- await yiyu.openView('current'|'history'|'all'|'favorites'|'charFavorites'|'mine') → 打开宿主可靠入口。
接口身份由宿主绑定，不能指定其他角色。美化内可提供历史、收藏、我的留言等主题化入口；系统底栏同时保留。收藏属于用户私人数据，代码不能把私人收藏转交角色，不调用模型、不写数据库、不保存私人内容副本。
工程约束：只输出HTML主体、完整CSS、完整JS，不输出html/head/body包裹与外部script。DOM中展示真实文字使用textContent而非innerHTML。DOM和状态先初始化，再await接口、绑定事件和启动动画。接口失败在场景内提供可理解提示；预览为空数据也必须具有完整视觉。测量的是iframe中央可用视口，不是整台手机；适配窄屏、短屏及横屏，主页和列表一屏内布局，只有展开的长正文可滚动，禁止全局touch-action:none。按钮至少约40px触控区，文字清晰可读。JS使用隔离执行的轻量DOM（querySelector/createElement/textContent/innerHTML/classList/style/dataset/addEventListener/onclick、定时器及RAF），渲染层只接收安全HTML和内联SVG。支持CSS响应式布局、CSS动画与点击/input/change/指针事件；使用window.innerWidth/innerHeight取得中央视口，resize时重排。不提供Canvas、真实布局测量/getBoundingClientRect、ResizeObserver、外链、内联事件属性、SVG foreignObject/SMIL或任意浏览器Window API。事件用addEventListener或onclick属性绑定，不在HTML写onclick字符串。复杂绘制使用SVG路径及CSS，不调用未实现接口。
动画可表现光影、轻摆、波纹、展开；控制数量与负载，静态状态也完整。遵守prefers-reduced-motion。离开时释放计时器/RAF/监听器/播放器。禁止父窗口DOM、存储、凭据、网络、弹窗、表单、导航、付费接口及任意宿主API。美化替换不得影响真实内容。
最终只输出以下六个完整独立标签，避免JSON转义长代码：
<yiyu-name>空间名称</yiyu-name>
<yiyu-description>20至50个中文字，简短描述空间本身的样子和氛围，仅用于外框简介。不写使用说明、统计、展示规则、设计依据或技术过程。</yiyu-description>
<yiyu-html>完整HTML主体</yiyu-html>
<yiyu-css>完整CSS</yiyu-css>
<yiyu-js>完整JavaScript</yiyu-js>
<yiyu-layout>1至6中的单个整数，等于主页实际可同时展示的内容位总数</yiyu-layout>
不要Markdown围栏、普通聊天格式、思考正文或额外工具调用。代码先作为草稿供预览，不声称已经发布或实际测试通过。输出前自查：中央场景没有重复名称简介、计数统计或规则说明；手机可读可点、空数据完整、接口名称参数准确、异常可见、重复点击不叠加动画、历史按需加载。`;
