// v4.4: bounded deterministic validation of a safe OpenAPI response subset.
// API_MONITOR_V44_VALIDATOR_AUDITED: unsupported constraints must NOT report PASS.
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const safeKey = (s) =>
  typeof s === 'string' && s.length <= 160 && !['__proto__', 'constructor', 'prototype'].includes(s);
const integer = (n) => typeof n === 'number' && Number.isInteger(n);
// Reject unsupported validation keywords rather than silently granting false PASS.
const SUPPORTED_SCHEMA_KEYS = new Set([
  'type',
  'nullable',
  'required',
  'properties',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'minProperties',
  'maxProperties',
  'minimum',
  'maximum',
  'format',
  '$ref',
  // OpenAPI/JSON Schema annotations with no assertion semantics.
  'title',
  'description',
  'default',
  'example',
  'examples',
  'deprecated',
  'readOnly',
  'writeOnly',
  'xml',
  'externalDocs',
  '$id',
  '$comment',
]);
const MAX_ARRAY_ITEMS = 2000;
const SUPPORTED_FORMATS = new Set(['date-time', 'date', 'uuid', 'email', 'uri']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validFormat(format, value) {
  if (format === 'uuid') return UUID_RE.test(value);
  if (format === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 320;
  if (format === 'uri') {
    try {
      const u = new URL(value);
      return Boolean(u.protocol) && Boolean(u.hostname);
    } catch {
      return false;
    }
  }
  if (format === 'date')
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'));
  if (format === 'date-time')
    return (
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) &&
      !Number.isNaN(Date.parse(value))
    );
  return false;
}
function internalRef(doc, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/') || ref.length > 300) return null;
  let cur = doc;
  for (const seg of ref.slice(2).split('/')) {
    const key = seg.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!safeKey(key) || (!plain(cur) && !Array.isArray(cur)) || !Object.hasOwn(cur, key)) return null;
    cur = cur[key];
  }
  return plain(cur) ? cur : null;
}
// Follow bounded, local OpenAPI references without accepting external URLs.
// A broken or cyclic reference must never turn validation into a false PASS.
function resolveTopLevelRef(document, input, label) {
  let node = input;
  const visiting = new Set();
  for (let depth = 0; plain(node) && Object.hasOwn(node, '$ref'); depth++) {
    if (depth >= 24) throw Error(`${label}: vượt giới hạn độ sâu $ref.`);
    const ref = node.$ref;
    if (typeof ref !== 'string' || visiting.has(ref))
      throw Error(`${label}: $ref không hợp lệ hoặc có vòng lặp.`);
    if (Object.keys(node).some((k) => !['$ref', 'summary', 'description', '$comment'].includes(k)))
      throw Error(`${label}: chưa hỗ trợ thuộc tính bổ sung cạnh $ref.`);
    visiting.add(ref);
    node = internalRef(document, ref);
    if (!node) throw Error(`${label}: không tìm thấy tham chiếu nội bộ.`);
  }
  return node;
}
export function validateSchema(schema, value, { document = schema, maxIssues = 30 } = {}) {
  const issues = [];
  const seen = new Set();
  maxIssues = Math.max(1, Math.min(30, Number.isInteger(maxIssues) ? maxIssues : 30));
  const add = (p, code, detail) => {
    if (issues.length < maxIssues) issues.push({ path: p, code, detail });
  };
  function walk(input, v, p, depth) {
    if (issues.length >= maxIssues) return;
    if (depth > 24) {
      add(p, 'DEPTH_LIMIT', 'Giới hạn độ sâu schema');
      return;
    }
    if (!plain(input)) {
      add(p, 'SCHEMA_INVALID', 'Schema không hợp lệ');
      return;
    }
    const s = input;
    for (const key of Object.keys(s))
      if (!SUPPORTED_SCHEMA_KEYS.has(key)) {
        add(p, 'UNSUPPORTED_KEYWORD', `Chưa hỗ trợ ràng buộc schema: ${key.slice(0, 80)}`);
        return;
      }
    if (s.format !== undefined && !SUPPORTED_FORMATS.has(s.format)) {
      add(p, 'UNSUPPORTED_FORMAT', 'Định dạng schema chưa được hỗ trợ');
      return;
    }
    // Malformed constraints must not be ignored and yield false PASS.
    if (s.required !== undefined && (!Array.isArray(s.required) || s.required.some((k) => !safeKey(k)))) {
      add(p, 'SCHEMA_INVALID', 'required phải là mảng tên trường hợp lệ');
      return;
    }
    if (s.properties !== undefined && !plain(s.properties)) {
      add(p, 'SCHEMA_INVALID', 'properties phải là object');
      return;
    }
    if (s.items !== undefined && !plain(s.items)) {
      add(p, 'UNSUPPORTED_ITEMS', 'items chưa được hỗ trợ');
      return;
    }
    if (
      s.additionalProperties !== undefined &&
      typeof s.additionalProperties !== 'boolean' &&
      !plain(s.additionalProperties)
    ) {
      add(p, 'SCHEMA_INVALID', 'additionalProperties phải là boolean hoặc schema');
      return;
    }
    if (s.enum !== undefined && (!Array.isArray(s.enum) || s.enum.length === 0)) {
      add(p, 'SCHEMA_INVALID', 'enum phải là mảng không rỗng');
      return;
    }
    for (const k of ['minLength', 'maxLength', 'minItems', 'maxItems', 'minProperties', 'maxProperties']) {
      if (s[k] !== undefined && (!integer(s[k]) || s[k] < 0)) {
        add(p, 'SCHEMA_INVALID', `${k} phải là số nguyên không âm`);
        return;
      }
    }
    for (const k of ['minimum', 'maximum']) {
      if (s[k] !== undefined && (typeof s[k] !== 'number' || !Number.isFinite(s[k]))) {
        add(p, 'SCHEMA_INVALID', `${k} phải là số hữu hạn`);
        return;
      }
    }
    if (typeof s.$ref === 'string') {
      // A recursive object schema may revisit the same $ref at a *different data path*.
      // Only a cycle that repeats without traversing data is invalid.
      if (Object.keys(s).some((k) => !['$ref', 'title', 'description', '$comment'].includes(k))) {
        add(p, 'UNSUPPORTED_REF_SIBLING', 'Chưa hỗ trợ ràng buộc bổ sung cạnh $ref');
        return;
      }
      const key = s.$ref,
        visit = key + '\0' + p;
      if (seen.has(visit)) {
        add(p, 'REF_CYCLE', 'Tham chiếu schema có vòng lặp');
        return;
      }
      const found = internalRef(document, key);
      if (!found) {
        add(p, 'REF_UNRESOLVED', 'Không tìm thấy tham chiếu nội bộ');
        return;
      }
      seen.add(visit);
      walk(found, v, p, depth + 1);
      seen.delete(visit);
      return;
    }
    if (s.nullable === true && v === null) return;
    let types = s.type;
    if (types !== undefined) {
      types = Array.isArray(types) ? types : [types];
      if (
        !types.length ||
        types.length > 8 ||
        types.some((x) => !['string', 'number', 'integer', 'boolean', 'null', 'array', 'object'].includes(x))
      ) {
        add(p, 'SCHEMA_INVALID', 'Kiểu dữ liệu không hợp lệ');
        return;
      }
      const fits = (t) =>
        t === 'null'
          ? v === null
          : t === 'object'
            ? plain(v)
            : t === 'array'
              ? Array.isArray(v)
              : t === 'integer'
                ? integer(v)
                : t === 'number'
                  ? typeof v === 'number' && Number.isFinite(v)
                  : typeof v === t;
      if (!types.some(fits)) {
        add(
          p,
          'TYPE',
          `Expected ${types.join('|')}, received ${v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v}`,
        );
        return;
      }
    }
    if (Array.isArray(s.enum) && !s.enum.some((x) => JSON.stringify(x) === JSON.stringify(v)))
      add(p, 'ENUM', 'Giá trị không thuộc enum');
    if (Object.hasOwn(s, 'const') && JSON.stringify(s.const) !== JSON.stringify(v))
      add(p, 'CONST', 'Giá trị không khớp hằng số');
    if (typeof v === 'string') {
      if (integer(s.minLength) && v.length < s.minLength)
        add(p, 'MIN_LENGTH', `Ít nhất ${s.minLength} ký tự`);
      if (integer(s.maxLength) && v.length > s.maxLength) add(p, 'MAX_LENGTH', `Tối đa ${s.maxLength} ký tự`);
      if (s.format && !validFormat(s.format, v)) add(p, 'FORMAT', 'Giá trị không đúng định dạng ' + s.format);
    }
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (typeof s.minimum === 'number' && v < s.minimum) add(p, 'MINIMUM', `Tối thiểu ${s.minimum}`);
      if (typeof s.maximum === 'number' && v > s.maximum) add(p, 'MAXIMUM', `Tối đa ${s.maximum}`);
    }
    if (Array.isArray(v)) {
      if (integer(s.minItems) && v.length < s.minItems) add(p, 'MIN_ITEMS', `Ít nhất ${s.minItems} phần tử`);
      if (integer(s.maxItems) && v.length > s.maxItems) add(p, 'MAX_ITEMS', `Tối đa ${s.maxItems} phần tử`);
      if (v.length > MAX_ARRAY_ITEMS) {
        add(p, 'ARRAY_LIMIT', 'Mảng vượt giới hạn 2000 phần tử được kiểm tra');
        return;
      }
      if (s.items !== undefined && !plain(s.items)) {
        add(p, 'UNSUPPORTED_ITEMS', 'Định nghĩa items chưa được hỗ trợ');
        return;
      }
      if (plain(s.items))
        v.forEach((e, i) => {
          if (issues.length < maxIssues) walk(s.items, e, `${p}[${i}]`, depth + 1);
        });
    }
    if (plain(v)) {
      const count = Object.keys(v).length;
      if (integer(s.minProperties) && count < s.minProperties)
        add(p, 'MIN_PROPERTIES', `Ít nhất ${s.minProperties} trường`);
      if (integer(s.maxProperties) && count > s.maxProperties)
        add(p, 'MAX_PROPERTIES', `Tối đa ${s.maxProperties} trường`);
      if (Array.isArray(s.required))
        for (const k of s.required) {
          if (safeKey(k) && !Object.hasOwn(v, k)) add(`${p}.${k}`, 'REQUIRED', 'Thiếu trường bắt buộc');
        }
      const props = plain(s.properties) ? s.properties : {};
      for (const [k, child] of Object.entries(props))
        if (safeKey(k) && Object.hasOwn(v, k)) walk(child, v[k], `${p}.${k}`, depth + 1);
      if (s.additionalProperties === false)
        for (const k of Object.keys(v))
          if (!Object.hasOwn(props, k))
            add(`${p}.${k}`, 'ADDITIONAL_PROPERTY', 'Trường không có trong schema');
      if (plain(s.additionalProperties))
        for (const k of Object.keys(v))
          if (!Object.hasOwn(props, k)) walk(s.additionalProperties, v[k], `${p}.${k}`, depth + 1);
    }
  }
  walk(schema, value, '$', 0);
  return { passed: issues.length === 0, issues };
}
export function normalizeOpenApi(document) {
  if (!plain(document) || !/^3\.(0|1)\./.test(document.openapi ?? ''))
    throw Error('Chỉ hỗ trợ OpenAPI 3.0 hoặc 3.1.');
  if (!plain(document.paths) || Object.keys(document.paths).length > 150)
    throw Error('OpenAPI phải có paths (tối đa 150).');
  const endpoints = [];
  for (const [path, methods] of Object.entries(document.paths)) {
    if (!path.startsWith('/') || path.length > 400 || !plain(methods))
      throw Error('Đường dẫn OpenAPI không hợp lệ.');
    for (const [method, op] of Object.entries(methods)) {
      if (!METHODS.includes(method.toUpperCase()) || !plain(op)) continue;
      if (!plain(op.responses)) continue;
      for (const [code, rawResponse] of Object.entries(op.responses)) {
        if (!/^(?:[1-5]\d\d|default)$/.test(code) || !plain(rawResponse)) continue;
        const res = resolveTopLevelRef(document, rawResponse, 'Response');
        const content = plain(res.content) ? res.content : {};
        const media = plain(content['application/json'])
          ? 'application/json'
          : (Object.keys(content).find((k) => k.endsWith('+json')) ?? null);
        const s = media && plain(content[media]?.schema) ? content[media].schema : null;
        const responseHeaders = Object.fromEntries(
          Object.entries(plain(res.headers) ? res.headers : {}).map(([name, header]) => [
            name,
            resolveTopLevelRef(document, header, 'Header'),
          ]),
        );
        endpoints.push({
          method: method.toUpperCase(),
          path,
          status: code,
          mediaType: media,
          unsupportedMedia: !media && Object.keys(content).length > 0,
          schema: s,
          responseHeaders,
        });
      }
    }
  }
  if (!endpoints.length || endpoints.length > 400)
    throw Error('Không tìm thấy response hợp lệ hoặc vượt quá 400 response.');
  return endpoints;
}
function matchingPath(pattern, actual) {
  const clean = (p) => p.split('?')[0].replace(/\/+$/, '') || '/';
  const a = clean(actual).split('/'),
    b = clean(pattern).split('/');
  return (
    a.length === b.length && a.every((x, i) => (b[i].startsWith('{') && b[i].endsWith('}')) || x === b[i])
  );
}
export function checkContractResponse(document, { method, url, statusCode, headers = {}, body }) {
  const definitions = normalizeOpenApi(document);
  const u = new URL(url);
  const pathname = u.pathname;
  const candidates = definitions.filter((x) => x.method === method && matchingPath(x.path, pathname));
  const issues = [];
  if (!candidates.length)
    return {
      passed: false,
      issues: [
        {
          path: '$request.path',
          code: 'PATH_MISSING',
          detail: 'Phương thức hoặc đường dẫn không có trong hợp đồng',
        },
      ],
    };
  const definition =
    candidates.find((x) => x.status === String(statusCode)) ?? candidates.find((x) => x.status === 'default');
  if (!definition)
    return {
      passed: false,
      issues: [
        {
          path: '$response.status',
          code: 'STATUS_MISMATCH',
          detail: `HTTP ${statusCode} không được khai báo`,
        },
      ],
    };
  if (definition.unsupportedMedia)
    issues.push({
      path: '$response.headers.content-type',
      code: 'UNSUPPORTED_MEDIA',
      detail: 'Loại response media chưa được hỗ trợ để xác nhận PASS',
    });
  if (definition.mediaType) {
    const content = String(headers['content-type'] ?? headers['Content-Type'] ?? '')
      .toLowerCase()
      .split(';', 1)[0]
      .trim();
    if (content !== definition.mediaType.toLowerCase())
      issues.push({
        path: '$response.headers.content-type',
        code: 'MEDIA_TYPE',
        detail: 'Content-Type không khớp OpenAPI',
      });
  }
  for (const [headerName, headerSpec] of Object.entries(definition.responseHeaders ?? {})) {
    const found = Object.entries(headers).find(([k]) => k.toLowerCase() === headerName.toLowerCase());
    if (headerSpec?.required && !found)
      issues.push({
        path: `$response.headers.${headerName}`,
        code: 'HEADER_REQUIRED',
        detail: 'Thiếu response header bắt buộc',
      });
    if (found && plain(headerSpec?.schema)) {
      let value = Array.isArray(found[1]) ? found[1].join(',') : String(found[1]);
      if (headerSpec.schema.type === 'integer' && /^-?(0|[1-9]\d*)$/.test(value)) value = Number(value);
      else if (headerSpec.schema.type === 'number' && /^-?(?:\d+)(?:\.\d+)?$/.test(value))
        value = Number(value);
      else if (headerSpec.schema.type === 'boolean' && ['true', 'false'].includes(value))
        value = value === 'true';
      issues.push(
        ...validateSchema(headerSpec.schema, value, { document }).issues.map((x) => ({
          ...x,
          path: `$response.headers.${headerName}`,
        })),
      );
    }
  }
  if (definition.schema) {
    let parsed;
    try {
      parsed = JSON.parse(body ?? '');
    } catch {
      return {
        passed: false,
        issues: [
          ...issues,
          { path: '$response.body', code: 'INVALID_JSON', detail: 'Response không phải JSON hợp lệ' },
        ],
      };
    }
    issues.push(...validateSchema(definition.schema, parsed, { document }).issues);
  }
  return {
    passed: !issues.length,
    issues: issues.slice(0, 30),
    matched: { method, path: definition.path, status: definition.status },
  };
}
// Compare the effective schema, not the $ref wrapper. Pair tracking terminates
// recursive object definitions; limits bound comparisons of arbitrary input.
function compareSchemaTree(beforeDoc, afterDoc, leftInput, rightInput, at, add, visited, depth = 0) {
  if (depth > 24) {
    add('SCHEMA_DEPTH_LIMIT', at);
    return;
  }
  const left = resolveTopLevelRef(beforeDoc, leftInput, 'Schema');
  const right = resolveTopLevelRef(afterDoc, rightInput, 'Schema');
  if (!plain(left) || !plain(right)) {
    add('SCHEMA_INVALID', at);
    return;
  }
  let rightSet = visited.get(left);
  if (rightSet?.has(right)) return;
  if (!rightSet) {
    rightSet = new WeakSet();
    visited.set(left, rightSet);
  }
  rightSet.add(right);
  const typeA = JSON.stringify(left.type ?? null),
    typeB = JSON.stringify(right.type ?? null);
  if (typeA !== typeB) add('TYPE_CHANGED', at);
  const oldProps = plain(left.properties) ? left.properties : {};
  const newProps = plain(right.properties) ? right.properties : {};
  for (const key of Object.keys(oldProps)) {
    if (!safeKey(key)) continue;
    if (!Object.hasOwn(newProps, key)) add('PROPERTY_REMOVED', `${at}.${key}`);
    else if (plain(oldProps[key]) && plain(newProps[key]))
      compareSchemaTree(
        beforeDoc,
        afterDoc,
        oldProps[key],
        newProps[key],
        `${at}.${key}`,
        add,
        visited,
        depth + 1,
      );
  }
  const requiredBefore = Array.isArray(left.required) ? left.required : [];
  const requiredAfter = Array.isArray(right.required) ? right.required : [];
  for (const key of requiredAfter)
    if (safeKey(key) && !requiredBefore.includes(key)) add('NEW_REQUIRED_FIELD', `${at}.${key}`);
  if (plain(left.items) && plain(right.items))
    compareSchemaTree(beforeDoc, afterDoc, left.items, right.items, `${at}[]`, add, visited, depth + 1);
  if (plain(left.additionalProperties) && plain(right.additionalProperties))
    compareSchemaTree(
      beforeDoc,
      afterDoc,
      left.additionalProperties,
      right.additionalProperties,
      `${at}.*`,
      add,
      visited,
      depth + 1,
    );
  if (left.additionalProperties !== false && right.additionalProperties === false)
    add('ADDITIONAL_PROPERTIES_RESTRICTED', at);
}
export function compareContracts(before, after) {
  const old = normalizeOpenApi(before),
    next = normalizeOpenApi(after);
  const changes = [];
  const add = (type, at) => {
    if (changes.length < 120) changes.push({ severity: 'BREAKING', type, at });
  };
  const signature = (e) => `${e.method} ${e.path} ${e.status}`;
  const map = new Map(next.map((e) => [signature(e), e]));
  for (const item of old) {
    const at = signature(item),
      n = map.get(at);
    if (!n) {
      add('REMOVED_RESPONSE', at);
      continue;
    }
    if (item.schema && n.schema) {
      try {
        compareSchemaTree(before, after, item.schema, n.schema, at, add, new WeakMap());
      } catch {
        add('REF_UNRESOLVED', at);
      }
    }
  }
  for (const item of next)
    if (!old.some((x) => signature(x) === signature(item)))
      if (changes.length < 120) changes.push({ severity: 'INFO', type: 'NEW_RESPONSE', at: signature(item) });
  return {
    breaking: changes.filter((x) => x.severity === 'BREAKING').length,
    changes: changes.slice(0, 120),
    note: 'Phân tích thay đổi phổ biến; không thay thế kiểm chứng tương thích toàn diện.',
  };
}
