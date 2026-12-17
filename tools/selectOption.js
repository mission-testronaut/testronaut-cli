export async function selectOption(browser, { selector, label, value, frame, timeoutMs = 10000 }) {
  if (!selector || (typeof label !== 'string') === (typeof value !== 'string')) {
    throw new Error('select_option requires selector and exactly one of label or value.');
  }
  const timeout = Math.max(100, Math.min(30000, Number(timeoutMs) || 10000));
  const root = frame ? browser.page.frameLocator(frame) : browser.page;
  const target = root.locator(selector);
  if (await target.count() > 1) throw new Error('select_option selector is ambiguous.');
  await target.waitFor({ state: 'visible', timeout });
  // selectOption waits for enabled matching options, including asynchronously populated lists.
  const selected = await target.selectOption(label !== undefined ? { label } : { value }, { timeout });
  const actual = await target.evaluate(el => ({
    tag: el.tagName, value: el.value,
    options: Array.from(el.selectedOptions || [], option => ({ label: option.label, value: option.value })),
  }));
  if (actual.tag !== 'SELECT' || !actual.options.length ||
      !actual.options.some(option => label !== undefined ? option.label === label : option.value === value)) {
    throw new Error('Dropdown selection did not persist. Re-inspect this field and its dependencies.');
  }
  return { selected, ...actual };
}
