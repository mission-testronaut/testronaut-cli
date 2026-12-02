// A row highlight can be hover styling. Resolve only a nearby, unambiguous
// native radio and verify the input itself after an option click.
export async function prepareRadioVerification(target, timeout = 3000) {
  const handle = await target.evaluateHandle(element => {
    if (element.matches('input[type="radio"]')) return element;
    if (element.matches('button, a, select, textarea, input')) return null;
    if (element instanceof HTMLLabelElement && element.control?.matches('input[type="radio"]')) return element.control;
    let candidate = element;
    for (let depth = 0; candidate && depth < 4; depth++, candidate = candidate.parentElement) {
      if (candidate.matches('form, fieldset, body, html')) break;
      const radios = candidate.querySelectorAll('input[type="radio"]');
      if (radios.length > 1) return null;
      if (radios.length === 1) return radios[0];
    }
    return null;
  });
  return async () => {
    try {
      const radio = handle.asElement();
      if (!radio) return;
      if (!await radio.isChecked()) await radio.check({ timeout });
      if (!await radio.isChecked()) throw new Error('Radio option was clicked but is still unchecked.');
    } finally {
      await handle.dispose();
    }
  };
}

// Passed directly to page.evaluate; keep this function self-contained.
export function serializeDocumentWithFormState() {
  const serializeDocument = (doc) => {
    const clone = doc.documentElement.cloneNode(true);

    const controls = doc.querySelectorAll('input, textarea, option');
    const copies = clone.querySelectorAll('input, textarea, option');
    controls.forEach((control, index) => {
      const copy = copies[index];
      if (control.matches('input[type="radio"], input[type="checkbox"]')) {
        copy.toggleAttribute('checked', control.checked);
        copy.setAttribute('data-testronaut-checked', String(control.checked));
      } else if (control.matches('textarea')) {
        copy.textContent = control.value;
      } else if (control.matches('option')) {
        copy.toggleAttribute('selected', control.selected);
      } else if (!control.matches('input[type="password"], input[type="file"]')) {
        copy.setAttribute('value', control.value);
      }
    });
    const sourceFrames = Array.from(doc.querySelectorAll('iframe'));
    const clonedFrames = Array.from(clone.querySelectorAll('iframe'));

    sourceFrames.forEach((sourceFrame, index) => {
      const clonedFrame = clonedFrames[index];
      if (!clonedFrame) return;
      // iframe is a raw-text element in HTML parsers. Use a temporary
      // custom element so Cheerio parses the embedded controls as markup.
      const serializedFrame = doc.createElement('testronaut-frame');
      for (const attribute of Array.from(clonedFrame.attributes)) {
        serializedFrame.setAttribute(attribute.name, attribute.value);
      }
      clonedFrame.replaceWith(serializedFrame);
      const label = sourceFrame.id || sourceFrame.name || sourceFrame.getAttribute('src') || `frame-${index + 1}`;
      serializedFrame.setAttribute('data-testronaut-frame', label);
      try {
        const childDocument = sourceFrame.contentDocument;
        if (!childDocument?.documentElement) throw new Error('inaccessible');
        serializedFrame.setAttribute('data-testronaut-frame-status', 'same-origin');
        serializedFrame.innerHTML = serializeDocument(childDocument);
      } catch {
        serializedFrame.setAttribute('data-testronaut-frame-status', 'cross-origin');
        serializedFrame.textContent = '[cross-origin frame, content not accessible]';
      }
    });

    return clone.outerHTML;
  };
  return serializeDocument(document);
}
