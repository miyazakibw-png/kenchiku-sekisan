import postcss, {
  type AtRule,
  type Node as PostcssNode,
  type Root,
  type Rule,
} from "postcss";

export const INPUT_FONT_SCALE_VALUE = "var(--input-font-scale, 1)";
export const INPUT_ONLY_CLASSES = ["mark-label", "title-text"] as const;

const INPUT_TAGS = new Set(["input", "select", "textarea"]);
const FONT_SIZE_KEYWORDS = new Set([
  "xx-small",
  "x-small",
  "small",
  "medium",
  "large",
  "x-large",
  "xx-large",
  "xxx-large",
  "smaller",
  "larger",
]);
const FONT_FEATURES = new Set([
  "all-petite-caps",
  "all-small-caps",
  "bold",
  "bolder",
  "condensed",
  "expanded",
  "extra-condensed",
  "extra-expanded",
  "italic",
  "light",
  "lighter",
  "medium",
  "normal",
  "oblique",
  "petite-caps",
  "semi-condensed",
  "semi-expanded",
  "small-caps",
  "ultra-condensed",
  "ultra-expanded",
]);

function splitSelectors(selectorList: string): string[] {
  const selectors: string[] = [];
  let start = 0;
  let parentheses = 0;
  let brackets = 0;
  let quote = "";

  for (let index = 0; index < selectorList.length; index += 1) {
    const character = selectorList[index];
    const next = selectorList[index + 1];
    if (quote !== "") {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "/" && next === "*") {
      const end = selectorList.indexOf("*/", index + 2);
      if (end >= 0) index = end + 1;
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(") parentheses += 1;
    else if (character === ")") parentheses -= 1;
    else if (character === "[") brackets += 1;
    else if (character === "]") brackets -= 1;
    else if (character === "," && parentheses === 0 && brackets === 0) {
      selectors.push(selectorList.slice(start, index).trim());
      start = index + 1;
    }
  }

  selectors.push(selectorList.slice(start).trim());
  return selectors.filter(Boolean);
}

function lastCompound(selector: string): string {
  let start = 0;
  let parentheses = 0;
  let brackets = 0;
  let quote = "";

  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    const next = selector[index + 1];
    if (quote !== "") {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "/" && next === "*") {
      const end = selector.indexOf("*/", index + 2);
      if (end >= 0) index = end + 1;
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(") parentheses += 1;
    else if (character === ")") parentheses -= 1;
    else if (character === "[") brackets += 1;
    else if (character === "]") brackets -= 1;
    else if (parentheses === 0 && brackets === 0) {
      const isColumnCombinator = character === "|" && next === "|";
      if (
        character === ">" ||
        character === "+" ||
        character === "~" ||
        /\s/.test(character) ||
        isColumnCombinator
      ) {
        start = isColumnCombinator ? index + 2 : index + 1;
        if (isColumnCombinator) index += 1;
        while (/\s/.test(selector[start] ?? "")) start += 1;
      }
    }
  }

  return selector.slice(start).trim();
}

function classesInCompound(compound: string): string[] {
  const classes: string[] = [];
  let brackets = 0;
  let quote = "";

  for (let index = 0; index < compound.length; index += 1) {
    const character = compound[index];
    if (quote !== "") {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "[") brackets += 1;
    else if (character === "]") brackets -= 1;
    else if (character === "\\" && brackets === 0) index += 1;
    else if (character === "." && brackets === 0) {
      let name = "";
      for (index += 1; index < compound.length; index += 1) {
        const part = compound[index];
        if (part === "\\" && index + 1 < compound.length) {
          name += compound[index + 1];
          index += 1;
        } else if (/[\w-]/.test(part) || part.charCodeAt(0) >= 128) {
          name += part;
        } else {
          index -= 1;
          break;
        }
      }
      if (name !== "") classes.push(name);
    }
  }

  return classes;
}

export function selectorTargetsInput(
  selector: string,
  inputOnlyClasses: readonly string[] = INPUT_ONLY_CLASSES,
): boolean {
  const compound = lastCompound(selector);
  const type = /^([a-zA-Z_][\w-]*|\*)/.exec(compound)?.[1]?.toLowerCase();
  if (type && type !== "*") return INPUT_TAGS.has(type);
  const classes = new Set(inputOnlyClasses);
  return classesInCompound(compound).some((name) => classes.has(name));
}

function selectorTargetsTextControl(
  selector: string,
  inputOnlyClasses: readonly string[] = INPUT_ONLY_CLASSES,
): boolean {
  const compound = lastCompound(selector);
  const type = /^([a-zA-Z_][\w-]*|\*)/.exec(compound)?.[1]?.toLowerCase();
  if (type && type !== "*") return type === "input" || type === "textarea";
  return classesInCompound(compound).some((name) =>
    inputOnlyClasses.includes(name),
  );
}

export function isInsidePrint(rule: Rule): boolean {
  let parent: PostcssNode | undefined | null = rule.parent;
  while (parent) {
    const atRule = parent.type === "atrule" ? (parent as AtRule) : null;
    if (
      atRule?.name.toLowerCase() === "media" &&
      /(^|[\s,(])print($|[\s,)])/i.test(atRule.params)
    ) {
      return true;
    }
    parent = parent.parent;
  }
  return false;
}

function topLevelTokens(value: string): string[] {
  const tokens: string[] = [];
  let start = -1;
  let parentheses = 0;
  let brackets = 0;
  let quote = "";

  for (let index = 0; index <= value.length; index += 1) {
    const character = value[index] ?? " ";
    if (quote !== "") {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(") parentheses += 1;
    else if (character === ")") parentheses -= 1;
    else if (character === "[") brackets += 1;
    else if (character === "]") brackets -= 1;
    else if (/\s/.test(character) && parentheses === 0 && brackets === 0) {
      if (start >= 0) {
        tokens.push(value.slice(start, index));
        start = -1;
      }
    } else if (start < 0) {
      start = index;
    }
  }

  return tokens;
}

function fontSizeFromShorthand(value: string): string | null {
  const tokens = topLevelTokens(value);
  if (tokens.length === 1 && /^var\(/i.test(tokens[0])) return null;

  for (const token of tokens) {
    const size = token.split("/", 1)[0];
    const normalized = size.toLowerCase();
    if (FONT_SIZE_KEYWORDS.has(normalized)) return size;
    if (/^(?:0|[-+]?(?:\d*\.)?\d+(?:[a-z]+|%))$/i.test(size)) return size;
    if (/^(?:calc|min|max|clamp|var|env)\(/i.test(size)) return size;
    if (FONT_FEATURES.has(normalized)) continue;
    if (/^(?:[1-9]00|1000)$/.test(normalized)) continue;
    if (/^(?:[-+]?(?:\d*\.)?\d+)(?:deg|grad|rad|turn)$/i.test(normalized))
      continue;
    if (token === "/") continue;
    break;
  }

  return null;
}

function scaledSize(value: string): string {
  return `calc(${value} * ${INPUT_FONT_SCALE_VALUE})`;
}

function hasLaterLineHeight(
  declaration: import("postcss").Declaration,
): boolean {
  let next = declaration.next();
  while (next) {
    if (next.type === "decl" && next.prop.toLowerCase() === "line-height")
      return true;
    next = next.next();
  }
  return false;
}

function transformRule(rule: Rule): void {
  const originalSelectors = splitSelectors(rule.selector);
  const inputSelectors = originalSelectors.filter((selector) =>
    selectorTargetsInput(selector),
  );
  if (inputSelectors.length === 0) return;
  const textControlSelectors = inputSelectors.filter((selector) =>
    selectorTargetsTextControl(selector),
  );

  const otherSelectors = originalSelectors.filter(
    (selector) => !selectorTargetsInput(selector),
  );
  if (otherSelectors.length > 0) {
    rule.before(rule.clone({ selector: otherSelectors.join(", ") }));
    rule.selector = inputSelectors.join(", ");
  }

  const declarations = rule.nodes?.filter(
    (node): node is import("postcss").Declaration => node.type === "decl",
  );
  if (!declarations) return;

  for (const declaration of declarations) {
    const property = declaration.prop.toLowerCase();
    if (property === "font-size") {
      const value = declaration.value.trim();
      if (
        /^(?:inherit|initial|unset|revert|revert-layer)$/i.test(value) ||
        value.includes("--input-font-scale")
      ) {
        continue;
      }
      declaration.value = scaledSize(value);
    } else if (property === "font") {
      const value = declaration.value.trim();
      if (value.toLowerCase() === "inherit") {
        const next = declaration.next();
        const hasScaledFontSize =
          next?.type === "decl" &&
          next.prop.toLowerCase() === "font-size" &&
          next.value.includes("--input-font-scale");
        if (!hasScaledFontSize) {
          declaration.after({
            prop: "font-size",
            value: scaledSize("1em"),
            important: declaration.important,
          });
        }
        if (
          textControlSelectors.length === 0 ||
          hasLaterLineHeight(declaration)
        )
          continue;
        const hasInheritedLineHeight = declarations.some(
          (item) =>
            item.prop.toLowerCase() === "line-height" &&
            item.value.includes("--input-inherited-line-height"),
        );
        if (hasInheritedLineHeight) continue;
        const fontSize = declaration.next();
        const insertionPoint =
          fontSize?.type === "decl" &&
          fontSize.prop.toLowerCase() === "font-size" &&
          fontSize.value.includes("--input-font-scale")
            ? fontSize
            : declaration;
        insertionPoint.after({
          prop: "line-height",
          value: "var(--input-inherited-line-height, inherit)",
          important: declaration.important,
        });
        continue;
      }
      const size = fontSizeFromShorthand(value);
      if (size === null) continue;
      const next = declaration.next();
      if (
        next?.type === "decl" &&
        next.prop.toLowerCase() === "font-size" &&
        next.value.includes("--input-font-scale")
      ) {
        continue;
      }
      declaration.after({
        prop: "font-size",
        value: scaledSize(size),
        important: declaration.important,
      });
    }
  }
}

function transformRoot(root: Root): void {
  root.walkRules((rule) => {
    if (
      isInsidePrint(rule) ||
      !rule.nodes?.some(
        (node) =>
          node.type === "decl" &&
          ["font", "font-size"].includes(node.prop.toLowerCase()),
      )
    ) {
      return;
    }
    transformRule(rule);
  });
}

export function transformInputFontScale(css: string): string {
  const root = postcss.parse(css);
  transformRoot(root);
  return root.toString();
}

export function inputFontScalePostcss() {
  return {
    postcssPlugin: "input-font-scale",
    Once(root: Root) {
      transformRoot(root);
    },
  };
}
