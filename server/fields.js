// 领域定义：每个领域带关键词（匹配资讯/公众号）、arXiv 检索式、OpenAlex 检索词
// 想加新领域，直接往这个数组里加一项即可，前后端自动识别。

export const FIELDS = [
  {
    id: 'battery',
    name: '电化学储能',
    icon: '🔋',
    color: '#c8f560',
    desc: '锌碘电池、锂电、电解质、界面调控',
    keywords: [
      '电池', '储能', '电解液', '电解质', '固态电池', '锂电', '锂金属', '锌碘', '锌离子', '钠离子',
      '液流电池', '正极', '负极', '电沉积', '界面调控', 'battery', 'batteries', 'electrolyte',
      'zinc-ion', 'zinc-iodine', 'zinc iodine', 'lithium metal', 'anode', 'cathode', 'solid-state'
    ],
    arxiv: '(cat:cond-mat.mtrl-sci OR cat:physics.app-ph OR cat:cond-mat.str-el) AND (all:battery OR all:electrolyte OR all:lithium OR all:zinc)',
    openalex: 'zinc iodine battery electrolyte interface'
  },
  {
    id: 'ai',
    name: '人工智能',
    icon: '🤖',
    color: '#7ad7ff',
    desc: '大模型、Agent、多模态、AI 系统',
    keywords: [
      '人工智能', '大模型', '大语言模型', '智能体', '多模态', '深度学习', '神经网络', '机器学习',
      '具身智能', 'AIGC', 'LLM', 'GPT', 'DeepSeek', 'Claude', 'Gemini', 'OpenAI', 'Anthropic',
      'AI', 'agent', 'agents', 'transformer', 'diffusion', 'multimodal', 'reasoning', 'RAG'
    ],
    arxiv: '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:cs.CV) AND (all:LLM OR all:agent OR all:multimodal OR all:transformer)',
    openalex: 'large language model agent multimodal reasoning'
  },
  {
    id: 'materials',
    name: '材料科学',
    icon: '🧪',
    color: '#ffb454',
    desc: '多孔碳、COF、MOF、二维材料、表征',
    keywords: [
      '材料', '多孔碳', 'MOF', 'COF', '二维材料', '石墨烯', '钙钛矿', '纳米材料', '纳米', '薄膜',
      '晶体', '催化材料', '高熵', 'MXene', 'materials', 'graphene', 'perovskite', 'nanomaterial',
      'porous carbon', '2D material', 'metal-organic'
    ],
    arxiv: 'cat:cond-mat.mtrl-sci',
    openalex: 'porous carbon COF MOF perovskite nanomaterials'
  },
  {
    id: 'catalysis',
    name: '催化化学',
    icon: '⚗️',
    color: '#ff8fb1',
    desc: '电催化、CO₂ 还原、光催化、单原子',
    keywords: [
      '催化', '电催化', '光催化', 'CO2还原', '二氧化碳还原', '析氢', '析氧', '单原子', '氢能',
      '反应机理', '催化catalysis', 'electrocatal', 'photocatal', 'CO2 reduction', 'hydrogen evolution',
      'oxygen evolution', 'single-atom', 'catalyst'
    ],
    arxiv: '(cat:physics.chem-ph OR cat:cond-mat.mtrl-sci) AND (all:catalysis OR all:electrocatalysis OR all:photocatalysis)',
    openalex: 'electrocatalysis CO2 reduction single atom catalyst'
  },
  {
    id: 'semiconductor',
    name: '半导体芯片',
    icon: '💾',
    color: '#b9a8ff',
    desc: '先进制程、光刻、封装、EDA、国产替代',
    keywords: [
      '半导体', '芯片', '晶圆', '光刻', '制程', '台积电', '中芯', '英伟达', 'NVIDIA', 'AMD', 'Intel',
      'ARM', 'RISC-V', 'HBM', 'GPU', 'CPU', '先进封装', 'EDA', 'chip', 'semiconductor', 'TSMC',
      'foundry', 'lithography', 'transistor', '2nm', '3nm'
    ],
    arxiv: '(cat:physics.app-ph OR cat:cs.AR OR cat:cond-mat.mes-hall) AND (all:semiconductor OR all:transistor OR all:chip)',
    openalex: 'semiconductor transistor advanced packaging lithography'
  },
  {
    id: 'quantum',
    name: '量子科技',
    icon: '⚛️',
    color: '#6ee7d8',
    desc: '量子计算、量子通信、量子传感',
    keywords: [
      '量子', '量子计算', '量子比特', '超导量子', '离子阱', '量子通信', '量子纠错', 'quantum',
      'qubit', 'quantum computing', 'quantum error correction'
    ],
    arxiv: 'cat:quant-ph',
    openalex: 'quantum computing qubit quantum error correction'
  },
  {
    id: 'biomed',
    name: '生物医药',
    icon: '🧬',
    color: '#ff9f7a',
    desc: '新药、基因治疗、mRNA、脑科学',
    keywords: [
      '生物医药', '新药', '药物', '基因', 'mRNA', '蛋白', '抗体', '疫苗', '癌症', '肿瘤', '神经科学',
      '脑科学', '临床试验', 'CRISPR', 'biotech', 'drug', 'gene therapy', 'protein', 'clinical trial'
    ],
    arxiv: '(cat:q-bio.BM OR cat:q-bio.QM OR cat:q-bio.NC) AND (all:protein OR all:drug OR all:gene)',
    openalex: 'drug discovery gene therapy mRNA protein structure'
  },
  {
    id: 'robotics',
    name: '机器人与具身智能',
    icon: '🦾',
    color: '#9be15d',
    desc: '人形机器人、自动驾驶、灵巧手',
    keywords: [
      '机器人', '人形机器人', '具身智能', '机械臂', '灵巧手', '自动驾驶', '无人机', '宇树', '特斯拉FSD',
      'robot', 'robotics', 'humanoid', 'embodied', 'autonomous driving', 'manipulation', 'drone'
    ],
    arxiv: 'cat:cs.RO',
    openalex: 'embodied intelligence humanoid robot manipulation autonomous driving'
  },
  {
    id: 'digital',
    name: '数码科技',
    icon: '📱',
    color: '#ffd166',
    desc: '手机、PC、硬件、评测、消费电子',
    keywords: [
      '数码', '手机', '笔记本', '显卡', '处理器', '小米', '华为', '苹果', 'iPhone', 'Mac', 'iPad',
      '耳机', '相机', '显示器', '掌机', 'NAS', '跑分', '评测', '固态硬盘', '内存', 'DDR5', 'OLED',
      'gadget', 'smartphone', 'laptop', 'review'
    ],
    arxiv: null,
    openalex: null
  },
  {
    id: 'programming',
    name: '编程与开源',
    icon: '💻',
    color: '#8ab4ff',
    desc: '开源项目、开发工具、Rust、AI 编程',
    keywords: [
      '开源', '程序员', '编程', '代码', 'GitHub', 'Rust', 'Python', 'JavaScript', 'TypeScript', 'Linux',
      'Docker', 'Kubernetes', '数据库', 'IDE', 'Copilot', 'Cursor', 'open source', 'developer', 'SDK'
    ],
    arxiv: 'cat:cs.SE',
    openalex: 'software engineering open source developer tools'
  }
];

export const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.id, f]));
export const FIELD_IDS = FIELDS.map((f) => f.id);

export function publicFields() {
  return FIELDS.map(({ id, name, icon, color, desc }) => ({ id, name, icon, color, desc }));
}

// ASCII 关键词按词边界匹配，中文关键词按包含匹配
export function matchFields(text, extraFieldIds = []) {
  const hay = String(text || '').toLowerCase();
  const hit = new Set(extraFieldIds.filter((id) => FIELD_MAP[id]));
  if (!hay) return [...hit];
  for (const f of FIELDS) {
    if (hit.has(f.id)) continue;
    for (const kw of f.keywords) {
      const k = kw.toLowerCase().trim();
      if (!k) continue;
      if (/^[a-z0-9 +#.-]+$/.test(k)) {
        const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`, 'i');
        if (re.test(hay)) {
          hit.add(f.id);
          break;
        }
      } else if (hay.includes(k)) {
        hit.add(f.id);
        break;
      }
    }
  }
  return [...hit];
}