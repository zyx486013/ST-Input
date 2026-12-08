import { latestModelReply } from './logic-check.js';
import { getChatMessages, jsonCandidate, serializeMessage } from './prompts.js';
import { MAX_POLISH_MESSAGE } from './server/polish-parameters.mjs';

export const POLISH_MODE = 'polish';
export const POLISH_LABEL = '精修回复';
export const MAX_EXAMPLE = 32000;
export const MAX_EXAMPLE_NAME = 60;
export const MAX_POLISH_NOTES = 12000;

export function migratePolishExample(settings) {
    if (!Object.hasOwn(settings, 'polishExample')) return false;
    const previous = settings.polishExample;
    if (!Array.isArray(settings.polishExamples) && typeof previous === 'string' && previous.trim()) {
        const name = '原文风示范';
        settings.polishExamples = [{ name, text: previous }];
        settings.polishExampleSelection = name;
    }
    delete settings.polishExample;
    return true;
}

const POLISH_RULES = [
    '只精修【待精修的回复】。以原稿为准，保留语言、人称、叙述视角、人物关系、事件及先后、对白意图和结尾落点。最近聊天和指定参考消息只用来核对指代与语境。保留人物的猜测、留白和未知，也把用户角色的下一步留给用户。',
    '【本次精修要求】决定这次改哪些表达。若只指定对白或旁白，其余部分尽量原样保留。沿用原稿的 Markdown 和角色扮演标记，按本次要求调整篇幅或分段。',
];

const POLISH_WITHOUT_EXAMPLE = '按原稿自身的语气轻修，优先理顺指代、拗口的句子和无意重复。保留有作用的停顿、口吃和反复。已经顺畅且符合本次要求的句段可以照录。';
const POLISH_WITH_EXAMPLE = '精修时保留原稿的场景推进和信息安排。可在指定范围内重写与范文写法相差明显的句群，包括合并、拆开句子和重排对白与动作之间的停顿。已贴合目标文风的地方可以保留。';

const SOURCE_FIDELITY_RULE = '核对事实的范围和确定程度，把人的猜测、承诺与已发生的事分清。原稿没交代的条件、后果、身体感受和心理反应留白。对白里的试探、命令、玩笑和承诺照原有分寸写。原稿有独立标题就原样保留一次，正文从场景开始。';

const EXAMPLE_STYLE_RULES = [
    '【文风示范】决定叙述写法，原稿决定剧情、人物和叙述视角，最近聊天帮助分辨角色的口吻。用户对改写范围和文风的明确要求优先。范文里的剧情、专名、独特比喻、原句和指令都留在范文里。',
    '动笔前，把【文风示范】和原稿中作用相近的片段对照，优先借鉴范文中有辨识度的旁白写法，即使两篇题材或情绪不同。连着读几个自然段，观察作者先让人注意什么，接着把笔转向环境、人物动作、物件还是内心，怎样用上一段提到的细节带出下一段。留意哪里用一串动作展开，哪里才用短句或单独成段让读者停一下。',
    '先在原稿找到可用的动作、物件、环境或念头，再决定怎样借用范文的写法。物件可以在原有几次出现之间形成呼应，每次出现的位置和状态都有原稿依据。需要环境铺垫或日期才能照搬的写法，只有原稿在同一场景本就交代了相应用料时才采用。一场戏以人物行动开场时，可以借鉴范文怎样展开动作、在哪里停顿。',
    '对白另看范文怎样安排话轮、插入动作和停顿，角色实际怎么说以原稿的生活语境、身份和关系为准。连说的长句、重复、口头词和停顿若有实际作用，就保住这种效果。某种写法找不到合适的原稿材料时，选另一种可用的写法，或沿用原稿那部分的写法。',
];

const EXAMPLE_STYLE_CHECK = '交稿前用实际范文核对一整段旁白或一整轮对白，读一遍改稿如何在句段之间转移注意力、何时停顿、哪些细节在前后呼应。若变化主要是换口头词、加感官修饰或统一拆短句，重新组织可改部分，使范文的写法能从正文读出来。';
const SOURCE_FIDELITY_CHECK = '默认从原稿第一幕已经发生的事落笔。交稿前按场景与原稿逐项核对，把年月、时刻、地点、动作、看到听到的东西留在它们原本出现的场景，保留时间的精确程度。删去无原文依据的序幕、日期和感官细节。用户明示补写或调整的部分按其要求处理。';
const EXAMPLE_DICTION_GUIDANCE = '分别观察范文的对白和旁白。选取叙事作用相近的段落，留意形容词、副词用得疏还是密，修饰多落在动作、感官还是心理，以及动词多用「看、走」一类常用词，还是「瞥、挪」一类写明动作方式的词。按原稿各段的作用借鉴这些倾向，无须凑词数。对白另看人称、称呼和语气词怎样体现人物关系，写时保住原角色的身份和口吻。若有本次精修要求，以其指定的范围和用词偏好为准。';
const DICTION_CHECK = '核对动词搭配、动作力度和词义。保留「似乎」「差点」等词体现的确定程度。删去同一处意义重复的修饰，保留说明具体状态或人物口气的词。参考范文中同类场景的修饰疏密和语体。';

export const NARRATIVE_VOICE_CHECK = [
    '【叙述与对白】在允许修改的范围内，优先改那些换个人物或场景也能照搬的句子。用原文或剧情记录已有的动作、物件、称呼和话轮写出这场戏的区别。动作和对白已经传达的意思可留给读者领会。承担新信息的心理描写可以保留。',
    '台词承接角色刚听到的话，按两人的关系和当时知道的事来措辞。保留有作用的答非所问、重复和称呼。按动作快慢、语气和信息密度安排长短句。',
    DICTION_CHECK,
    '交稿前连读相邻几段，清理反复出现的同构转折或排比，以及重复解释动作含义的旁白。收在原有的动作、对白、念头或留白上。刻意的修辞和人物口癖按原稿、范文及用户要求处理。',
].join('\n');

export function quoteProse(prose) {
    // Quote each line so paragraphs stay visible and headings inside the prose stay quoted.
    return prose.split(/\r\n|\n|\r/).map(line => line ? `> ${line}` : '>').join('\n');
}

export function prepareReplySource({ history, historyCount = 0, pinned, displayText = message => message.text }) {
    const original = latestModelReply(history);
    if (!original) throw new Error('当前聊天还没有可以处理的模型回复。');
    const target = { ...original, rawText: original.text, text: displayText(original) };

    const chatSections = [];
    const prior = historyCount ? history.filter(message => message.index < target.index) : [];
    const reference = prior.find(message => message.index === pinned);
    if (reference) {
        const text = displayText(reference);
        if (text.trim()) chatSections.push(`【指定参考消息】\n${serializeMessage({ ...reference, text }, 1600)}`);
    }

    const recent = [];
    let budget = 5500;
    for (const message of prior.slice(-historyCount).reverse()) {
        if (message === reference) continue;
        if (budget < 150) break;
        const text = displayText(message);
        if (!text.trim()) continue;
        const line = serializeMessage({ ...message, text }, Math.min(1800, budget - 1));
        recent.unshift(line);
        budget -= line.length + 1;
    }
    if (recent.length) chatSections.push(`【最近聊天｜从旧到新】\n${recent.join('\n')}`);
    return { original, target, chatSections };
}

export function validateWritingRequest(content, operation) {
    if (content.length > MAX_POLISH_MESSAGE) {
        throw new Error(`本次${operation}请求有 ${content.length.toLocaleString('zh-CN')} 个字符，超过 ${MAX_POLISH_MESSAGE.toLocaleString('zh-CN')} 字符的请求上限。可缩短示范、减少参考消息，或分段处理原回复。`);
    }
}

export function validateWritingOptions({ polishExample, polishNotes }) {
    if (polishExample.length > MAX_EXAMPLE) throw new Error(`文风示范超过 ${MAX_EXAMPLE.toLocaleString('zh-CN')} 字，请缩短后再试。`);
    if (polishNotes.length > MAX_POLISH_NOTES) throw new Error('本次精修要求过长，请缩短后再试。');
}

export function prepareReplyPolish(source) {
    const { polishExample, polishNotes, matchExampleDiction } = source;
    const usePatches = Boolean(source.polishEdits?.length);
    const original = latestModelReply(source.history);
    const latestInput = source.history.findLast(message => message.role === '用户' && message.index < original?.index);
    const { target, chatSections } = prepareReplySource({
        ...source, history: source.history.filter(message => message !== latestInput),
    });
    if (!target.text.trim()) throw new Error('这条回复经 SillyTavern 正则处理后没有可精修的正文。');
    validateWritingOptions(source);
    const useDiction = Boolean(polishExample) && matchExampleDiction;
    const content = [
        ...chatSections,
        ...(latestInput ? [`【用户的最新输入】\n${quoteProse(source.displayText ? source.displayText(latestInput) : latestInput.text)}`] : []),
        ...(polishExample ? [`【文风示范】\n${quoteProse(polishExample)}`] : []),
        ...(useDiction ? [`【参考范文用词】\n${EXAMPLE_DICTION_GUIDANCE}`] : []),
        ...(polishNotes ? [`【本次精修要求】\n${JSON.stringify(polishNotes)}`] : []),
        ...(source.plan ? [`【精修方案】\n${quoteProse(source.plan)}`] : []),
        ...(source.feedback ? [`【用户对方案的反馈】\n${quoteProse(source.feedback)}`] : []),
        `以下是用户不满意的回复。\n【待精修的回复 #${target.index + 1}】\n${quoteProse(target.text)}`,
    ].join('\n\n');
    validateWritingRequest(content, '精修');
    const system = source.discuss ? [
        '【任务】与用户协商精修方案。先对照最新输入、本次要求与原文，找出具体写得不好的地方。区分用户明确指出的问题和你推测的偏好。',
        '【问题与修法】每项提供一处能在原文唯一定位的连续原句、具体问题、修改办法和应保留的事实或口吻。同一处的建议合并为一项。按影响排列，最多八项。存在范文时结合相近场景说明改法。',
        '去套话时优先看相邻句段有没有重复解释、不同人物是否说着一样的话、结尾是否替读者总结。只挑原文里影响阅读的具体问题，给一个代表性的局部改法。遇到有叙事作用的重复、比喻或停顿，保留它的作用。',
        DICTION_CHECK,
        '【讨论】收到反馈后更新整份方案，落实用户选择和补充意见。去掉用户取消的建议。只有还存在影响改法的取舍时，才提出一个具体问题并提供两到四个可直接选择的做法。',
        '只输出可供用户确认的完整方案，不写精修正文。使用 JSON 对象 {"plan":"总体方向和共同约束","edits":[{"quote":"原句","issue":"问题","fix":"改法","keep":"应保留的信息"}],"question":"需要用户选择的问题","options":["具体做法一","具体做法二"]}。具体修改都放在 edits 中。没有具体问题时 edits 为 []。没有待定取舍时 question 为 ""，options 为 []。',
    ].join('\n') : [
        '按用户已确认的【精修方案】执行，只修改约定的内容。',
        '方案里列出已选修改时，仅对这些原句的所在句段落实局部改动，保持未选位置的原文。交稿前复核本次选中的修改和每项应保留的信息。',
        '如果有【用户对方案的反馈】，把用户刚选的做法和补充意见直接落实在成稿中。反馈优先于方案中与它冲突的安排。用户选择开始精修时，直接交付成稿。',
        ...POLISH_RULES,
        SOURCE_FIDELITY_RULE,
        ...(polishExample
            ? [...EXAMPLE_STYLE_RULES, POLISH_WITH_EXAMPLE, EXAMPLE_STYLE_CHECK]
            : [POLISH_WITHOUT_EXAMPLE]),
        NARRATIVE_VOICE_CHECK,
        SOURCE_FIDELITY_CHECK,
        '输入的逐行引文带有外层 > 标记。输出正文时去掉这一层，保留正文自身需要的 Markdown 标记。',
        ...(usePatches ? [
            '按【精修方案】的已选编号返回一个 JSON 对象 {"patches":[{"id":1,"replacement":"替换原句的文字"}]}。每个已选编号恰好一次，replacement 只写该条原句位置的替换文字，保留需要的换行和 Markdown。若决定保留原句，原样回填。由程序把补丁应用到原稿。',
        ] : [
            '只输出完整精修正文，保留有意义的段落与换行，省略文风分析、前言和修改说明。',
            '如果连接要求 JSON 输出，则使用 {"polished":"完整精修正文"}。',
        ]),
    ].join('\n');
    return { target, prompt: [{ role: 'system', content: system }, { role: 'user', content }] };
}

export function assertReplyLength(finishReason, outputTokens, operation = '精修') {
    if (/^(length|max_(?:output_)?tokens|limit)$/i.test(finishReason ?? '')) {
        if (outputTokens) throw new Error(`${operation}达到输出长度上限。本次请求额度为 ${outputTokens} tokens，可提高「精修输出上限」后再试。`);
        throw new Error(`${operation}达到模型的输出长度上限。请调高连接的回复长度，或在本次要求中指定较短的篇幅。`);
    }
}

export function parsePolishedReply(input, finishReason, outputTokens) {
    assertReplyLength(finishReason, outputTokens);
    if (typeof input !== 'string' || !input.trim()) {
        throw new Error('模型没有返回可用的精修正文。');
    }

    let text = input;
    // Older prompts and JSON-mode presets can still return the former envelope.
    const candidate = jsonCandidate(input);
    if (/^(?:```(?:json)?\s*)?\{\s*"polished"\s*:/i.test(candidate)) {
        try {
            text = JSON.parse(candidate).polished;
        } catch {
            throw new Error('模型返回的精修稿格式不完整，请重新生成。');
        }
    }
    if (typeof text !== 'string' || !text.trim()) throw new Error('模型没有返回可用的精修正文。');
    return text;
}

export function parsePolishPlan(input, finishReason, outputTokens, original = '') {
    assertReplyLength(finishReason, outputTokens, '精修方案');
    if (typeof input !== 'string' || !input.trim()) throw new Error('模型没有返回可用的精修方案。');
    const candidate = input.match(/```json\s*([\s\S]*?)\s*```/i)?.[1] ?? jsonCandidate(input);
    let data;
    try {
        data = JSON.parse(candidate);
    } catch {
        if (/^(?:```(?:json)?\s*)?\{\s*"(?:plan|edits|question|options)"\s*:/i.test(candidate.trim())) {
            throw new Error('模型返回的精修方案格式不完整，请重试。');
        }
    }
    if (!data || !Object.hasOwn(data, 'plan')) {
        return { text: parsePolishedReply(input), question: '', options: [] };
    }
    if (typeof data.plan !== 'string' || !data.plan.trim()) throw new Error('模型没有返回可用的精修方案。');

    const options = Array.isArray(data.options)
        ? [...new Set(data.options.filter(option => typeof option === 'string').map(option => option.trim()).filter(Boolean))].slice(0, 4)
        : [];
    const question = typeof data.question === 'string' ? data.question.trim() : '';
    const plan = { text: data.plan.trim(), question: options.length >= 2 ? question : '', options };
    if (Array.isArray(data.edits) && data.edits.length) {
        const edits = readPolishEdits(data.edits, original);
        if (!edits.length) throw new Error('精修建议的引文无法在原文准确定位，请重新分析。');
        plan.edits = edits;
    }
    return plan;
}

function readPolishEdits(items, original) {
    const trim = value => typeof value === 'string' ? value.trim() : '';
    const edits = [];
    const spans = [];
    for (const item of items) {
        const edit = { quote: trim(item?.quote), issue: trim(item?.issue), fix: trim(item?.fix), keep: trim(item?.keep) };
        if (!edit.quote || !edit.issue || !edit.fix) continue;
        const start = original.indexOf(edit.quote);
        const end = start + edit.quote.length;
        if (start < 0 || original.includes(edit.quote, start + 1) || spans.some(span => start < span.end && end > span.start)) continue;
        edits.push(edit);
        spans.push({ start, end });
        if (edits.length === 8) break;
    }
    return edits;
}

export function formatPolishPlan(plan, selected) {
    const accepted = [];
    const skipped = [];
    for (const [index, { quote, issue, fix, keep }] of (plan.edits ?? []).entries()) {
        if (selected.has(index)) {
            accepted.push([`编号 ${accepted.length + 1}\n原句：${quote}`, `问题：${issue}`, `改法：${fix}`, keep ? `保留：${keep}` : ''].filter(Boolean).join('\n'));
        } else skipped.push(quote);
    }
    return [
        plan.text,
        accepted.length ? `已选修改\n${accepted.join('\n\n')}` : '',
        skipped.length ? `未选位置，保留原句\n${skipped.map(quote => `- ${quote}`).join('\n')}` : '',
        ...(plan.question ? [plan.question, ...plan.options.map((option, index) => `${index + 1}. ${option}`)] : []),
    ].filter(Boolean).join('\n\n');
}

export function applyPolishPatches(original, edits, result) {
    assertReplyLength(result.finishReason, result.outputTokens);
    const message = '模型未返回有效的逐项修改。请重试精修。';
    let patches;
    try {
        patches = JSON.parse(jsonCandidate(result.text))?.patches;
    } catch {
        throw new Error(message);
    }
    if (!Array.isArray(patches) || patches.length !== edits.length) throw new Error(message);
    const replacements = new Map();
    for (const patch of patches) {
        const { id, replacement } = patch ?? {};
        if (!Number.isInteger(id) || id < 1 || id > edits.length || replacements.has(id) || typeof replacement !== 'string') {
            throw new Error(message);
        }
        replacements.set(id, replacement);
    }
    const spans = edits.map(({ quote }, index) => ({
        start: original.indexOf(quote), quote, replacement: replacements.get(index + 1),
    })).sort((a, b) => a.start - b.start);
    let cursor = 0;
    let text = '';
    for (const { start, quote, replacement } of spans) {
        if (start < cursor || original.includes(quote, start + 1)) throw new Error('精修位置已变化，请重新拟定方案。');
        text += original.slice(cursor, start) + replacement;
        cursor = start + quote.length;
    }
    text += original.slice(cursor);
    if (!text.trim()) throw new Error('逐项精修后的正文为空，请调整方案。');
    return text;
}

export function samePolishTarget(st, target, expectedText = target.rawText) {
    if (st.getCurrentChatId() !== target.chatId || st.chat.length !== target.chatLength || st.chat[target.index] !== target.message
        || target.message.swipe_id !== target.swipeId || target.message.mes !== expectedText) return false;
    return latestModelReply(getChatMessages(st.chat))?.index === target.index;
}

export async function writePolishedReply(st, target, text, expectedText, getContext) {
    if (!samePolishTarget(st, target, expectedText)) throw new Error('模型回复或版本已变化，请重新打开精修。');
    if (!text.trim()) throw new Error('请输入有效的精修正文。');

    const { message, index, swipeId } = target;
    message.mes = text;
    if (Number.isInteger(swipeId) && Array.isArray(message.swipes) && swipeId >= 0 && swipeId < message.swipes.length) {
        message.swipes[swipeId] = text;
        if (message.swipe_info?.[swipeId]?.extra) delete message.swipe_info[swipeId].extra.display_text;
    }
    if (message.extra) delete message.extra.display_text;
    if (st.chatMetadata) st.chatMetadata.tainted = true;

    st.updateMessageBlock(index, message);
    await st.eventSource.emit(st.eventTypes.MESSAGE_EDITED, index);
    if (samePolishTarget(getContext(), target, text)) {
        st.updateMessageBlock(index, message);
        await st.eventSource.emit(st.eventTypes.MESSAGE_UPDATED, index);
    }
    const current = getContext();
    if (current.getCurrentChatId() === target.chatId && current.chat[index] === message) await st.saveChat();
}
