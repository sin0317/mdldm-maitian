// 人在页面上确认「我点过了」之后该落什么状态。
// 平台上记下的发表时间优先，没有才用这一期的计划时间。时间还在未来就是已定时，到点或没有定时才是已发布。
export function manualConfirmState({ schedule, publishedAt } = {}, now = Date.now()) {
  const specific = Date.parse(publishedAt || '');
  const planned = Date.parse(schedule || '');
  const at = Number.isFinite(specific) ? specific : planned;
  return Number.isFinite(at) && at > now ? 'scheduled' : 'published';
}

// 人工标记只纠正「已发布 / 已定时」。其它状态（失败、待发布）保持原样。
export function resolveManualMark(requested, times, now = Date.now()) {
  if (requested !== 'published' && requested !== 'scheduled') return requested;
  return manualConfirmState(times, now);
}
