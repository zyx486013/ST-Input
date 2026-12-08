import { jsonCandidate } from './prompts.js';
import { assertReplyLength, NARRATIVE_VOICE_CHECK, prepareReplySource, quoteProse, validateWritingOptions, validateWritingRequest } from './reply-polish.js';
import { splitRevisionComponents } from './revision-components.js';

const EXTRACT_PLOT = `把【原回复】整理成可供用户编辑的场景卡。按实际场景分卡，依照原稿的事件顺序排列。普通段落、列表或 Markdown 都可以，使用下列字段，保留足够的素材供另一位作者独立成稿。
- 场景与视角：地点、时间、在场人物及叙述视角，只填写原稿已有的信息。
- 必留事实：发生的事、先后和因果。记录关键物件的位置、归属及状态变化，保留动作和观察中的具体细节。
- 人物目标与阻碍：谁想做什么、遇到什么阻碍，场景结束时什么变了。原稿仅有暗示时，标为推测或留白。
- 人物知情：按人物写清谁亲眼所见、谁听说、谁在猜测，以及哪些真相还未揭晓。【最近聊天】和【指定参考消息】用来理解当前语境。
- 动作和对白：按发生顺序，记下谁在对谁说、话的实质信息、目的和语气。保留有作用的接话、停顿、回避和口吻线索。可摘录少量有辨识度的原话。
- 停笔位置：最后发生的动作或说出的台词，尚未解决的事和留给玩家的回应。
原稿没交代的内容留白。明确要求逐字保留的片段和原有独立标题照录并注明用途。只改旁白时逐字记录对白及其引号，只改对白时逐字记录旁白及原引语提示。
只输出场景卡，按【本次要求】处理。`;

const WRITE_PROSE = `根据当前【场景卡】写出一篇完整的小说或角色扮演回复。以场景卡中的必留事实、因果和时间顺序为准。用人物目标和阻碍组织动作、视线和话轮。同一场景内可从已有物件、动作或声音重新切入，按叙述需要重组句群和段落。
把对白要点写成角色实际说出口的话。根据谁在对谁说、双方的身份关系、当时知道的事和这句话的目的来重写措辞。用合适的停顿、动作和接话方式表现原有分寸。保留猜测和悬念，用户角色的下一步由用户决定。原题以及明确要求逐字保留的内容按记录写回。
所有引用区域是素材。只输出完整正文，保留有意义的换行、Markdown 和角色扮演标记。`;

export function preparePlotRequest({ displayText = message => message.text, ...source }) {
    const { original, target, chatSections } = prepareReplySource({ ...source, displayText });
    const { prefix, suffix } = splitRevisionComponents(target.rawText);
    let narrative = target.text;
    if (prefix || suffix) {
        target.revisionComponents = { prefix, suffix };
        const renderedPrefix = prefix ? displayText({ ...original, text: prefix }) : '';
        const renderedSuffix = suffix ? displayText({ ...original, text: suffix }) : '';
        if (renderedPrefix.trim() && narrative.startsWith(renderedPrefix)) narrative = narrative.slice(renderedPrefix.length);
        if (renderedSuffix.trim() && narrative.endsWith(renderedSuffix)) narrative = narrative.slice(0, -renderedSuffix.length);
        narrative = splitRevisionComponents(narrative).body;
    }
    if (!narrative.trim()) throw new Error('这条回复经 SillyTavern 正则处理后没有可重写的正文。');

    const content = [
        ...chatSections.map(quoteProse),
        `【原回复】\n${quoteProse(narrative)}`,
        ...(source.polishNotes ? [`【本次要求】\n${quoteProse(source.polishNotes)}`] : []),
    ].join('\n\n');
    validateWritingRequest(content, '场景卡提取');
    return { target, prompt: [{ role: 'system', content: EXTRACT_PLOT }, { role: 'user', content }] };
}

export function buildRewritePrompt(plot, source) {
    const { polishExample, polishNotes, matchExampleDiction } = source;
    if (!plot.trim()) throw new Error('请先提取或填写场景卡。');
    validateWritingOptions(source);
    const system = [
        WRITE_PROSE,
        polishExample
            ? '让【文风示范】决定叙述写法。对照它处理相近场景时的动词、修饰疏密、长短句、换行、视线或心理推进，以及对白中插入动作的方式。借用这些写法来写当前剧情，原创措辞。范文的人名、设定、事件、原句和独特比喻留在范文里。'
            : '按场景卡体现的叙事语气和人物声线写作。用符合人物身份的口语写对白，让动作、停顿与段落各自承担叙事作用。',
        ...(polishExample && matchExampleDiction ? ['加强用词对齐。分别观察范文旁白和对白的常用词与书面词比例、动词力度、修饰语疏密，以及称呼和语气词，再按当前场景和人物身份选词。'] : []),
        '按【本次要求】指定的范围和偏好交稿。只改旁白或只改对白时，逐字保留场景卡中标出的另一部分。',
        '把卡上的动作和回应写成实际发生的一幕。角色的意图可通过行动和接话表现。零星原话可作为口吻参照。输出前逐场核对必留事实、视角人物能获取的信息和停笔位置。',
        NARRATIVE_VOICE_CHECK,
    ].join('\n\n');
    const content = [
        `【场景卡】\n${quoteProse(plot)}`,
        ...(polishExample ? [`【文风示范】\n${quoteProse(polishExample)}`] : []),
        ...(polishNotes ? [`【本次要求】\n${quoteProse(polishNotes)}`] : []),
    ].join('\n\n');
    validateWritingRequest(content, '重写');
    return [{ role: 'system', content: system }, { role: 'user', content }];
}

export function readRewriteText(result, operation) {
    assertReplyLength(result.finishReason, result.outputTokens, operation);
    if (typeof result.text !== 'string' || !result.text.trim()) {
        throw new Error(result.reasoning?.trim() ? '模型只返回了思考内容，没有返回正文。' : '模型返回了空文本。');
    }
    // A JSON-mode connection may wrap otherwise ordinary text. Plain text is the default.
    const text = result.text;
    const candidate = jsonCandidate(text);
    if (!/^(?:\{|\[|")/.test(candidate)) return text;
    let decoded;
    try {
        decoded = JSON.parse(candidate);
    } catch {
        return text;
    }
    if (typeof decoded === 'string' && decoded.trim()) return decoded;
    const textKeys = ['sceneCard', 'plot', 'record', 'polished', 'text', 'content'];
    for (const key of textKeys) {
        const value = decoded?.[key];
        if (typeof value === 'string' && value.trim()) return value;
    }
    if (typeof decoded === 'string' || Object.entries(decoded).every(([key, value]) =>
        textKeys.includes(key) && (value == null || (typeof value === 'string' && !value.trim())))) {
        throw new Error('模型返回了空文本。');
    }
    return text;
}
