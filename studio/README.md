# VSR Studio

Studio là lớp authoring độc lập với runtime engine. Scenario JSON của VSR vẫn là định dạng lưu trữ và trao đổi chuẩn; Studio không tạo một định dạng scenario thứ hai.

Hiện tại ưu tiên builder core. UI, preview, autosave và tích hợp engine được xây ở các lớp phía trên sau khi hợp đồng dữ liệu đã ổn định.

## Cấu trúc hiện tại

```
studio/
├── README.md
└── builder/
    └── core/
        ├── index.js
        ├── diagnostics.js
        ├── json.js
        ├── registry.js
        ├── effect-contracts.js
        ├── requirement-contracts.js
        ├── document.js
        ├── requirement.js
        └── effect.js
```

## Phân định nguồn sự thật

Studio đối chiếu hai lớp, không đánh đồng chúng:

- **JSON Schema**: cấu trúc dữ liệu cho phép, kiểu dữ liệu, enum, trường bắt buộc và các điều kiện schema.
- **Engine runtime**: dispatch handler, strategy thực sự được gọi, các key được đọc, default value, điều kiện kết hợp và hành vi thực thi.

Các contract trong `effect-contracts.js` được xây theo từng nhánh handler `type + subtype`; CMS dùng `type + table`, VFX dùng subtype do presentation adapter quyết định. Không lấy danh sách field chung của `runnable_wrapper` làm danh sách field hợp lệ cho mọi Effect.

Khi schema và runtime không đồng nhất, contract phải ghi nhận sai khác và validator phải ưu tiên tránh tạo cấu hình mà runtime không thể xử lý. Những sai khác chưa thể kết luận được phát ra warning thay vì âm thầm sửa dữ liệu.

## Core API

Import từ `studio/builder/core/index.js`.

### Document

```js
const doc = createStudioDocument(scenario);

doc.toJSON();                  // JSON-safe copy
doc.get('actions.open');       // read-only cloned value
doc.validateRequirement(req);  // Requirement structure
doc.validateEffects(list);     // Runnable sequence
doc.validateReferences();      // cross-reference checks
doc.validateAll();             // structure + references
```

### Requirement

```js
const req = createRequirementGroup('AND', [
  createRequirementCheck('state', {
    property: 'has_key',
    op: '==',
    value: true
  })
]);

const result = validateRequirementNode(req, {
  templates: scenario.templates?.requirements || {}
});
```

Requirement là expression tree. Root phải là `{ logic, check }` hoặc `{ ref }`; check đơn chỉ được dùng trong `check[]`. `NOT` và `logic: null` phải có đúng một node con. Core không đánh giá pass/fail trên runtime state.

### Effect

```js
const payload = createEffectPayload('set', 'state', {
  target: 'has_key',
  dataType: 'bool',
  value: true
});

const list = [
  createRunnable('set', payload),
  createEffectReference('unlock_door')
];

const result = validateRunnableList(list, {
  templates: scenario.templates?.effects || {},
  validateRequirement: req => validateRequirementNode(req, {
    templates: scenario.templates?.requirements || {}
  })
});
```

`createEffectPayload(type, subtype, fields)` tạo payload skeleton theo handler branch. Với CMS, tham số thứ hai là `table`; với VFX, subtype được chuyển tiếp tới presentation adapter. Các giá trị ID để trống trong skeleton là placeholder có chủ ý và sẽ bị validator báo lỗi.

### Diagnostics

Kết quả validation có dạng:

```js
{
  valid: false,
  diagnostics: [
    {
      code: 'EFF_FIELD_REQUIRED',
      message: '...',
      path: 'actions.open.effect[0].target',
      severity: 'error',
      source: 'effect'
    }
  ],
  summary: { error: 1, warning: 0, info: 0 }
}
```

`path` là JSON path ổn định để UI sau này focus đúng trường. Validator không mutate scenario, không tự thêm default vào dữ liệu và không tự xóa key lạ.

## Semantics bắt buộc phải bảo toàn

- Effect là sequence có thứ tự; không sort hoặc gộp Runnable.
- `skip` bỏ qua Runnable hiện tại.
- `req` là gate cho Runnable hiện tại; không đạt điều kiện thì bỏ qua bước đó, không dừng cả danh sách.
- `skip_all` dừng các Runnable còn lại.
- `type: effect` là wrapper; `ref` và `inline` có thể cùng tồn tại, khi đó engine xử lý template trước rồi inline.
- Inline Effect payload và Runnable wrapper là hai lớp schema khác nhau.
- Requirement invalid phải fail-closed; không để `NOT` biến invalid child thành pass.
- Action phase `normal/pass/fail/pwFailed` là các phase riêng; Studio không tự diễn giải lại thứ tự thực thi của Action.

## Các điểm schema/runtime cần lưu ý

- `set/router` có thể bỏ `target`; engine dùng active router hiện tại.
- `set/state` bắt buộc khai báo `dataType`; int cần `operation`, bool/str không được có operation.
- `set/action_count` không hỗ trợ `mode`.
- `set/sprite` có override motion chỉ khi property=position; runtime còn hỗ trợ property transform.
- `characters.edit_stats` field=unknown dùng mode enable/disable; current/max dùng mode set/adjust/full.
- `characters.moving` add/remove/replace chỉ làm việc với moveList; remove/replace cần index.
- `cms` là type + table + column + method; value phụ thuộc đúng tổ hợp này.
- `notify` mặc định subtype=toast; `vfx` subtype được chuyển tiếp sang presentation.vfx.exec.
- LogicSystem có một số sai khác giữa schema và runtime: ví dụ stats.field phải có trong checkSingle dù schema không bắt buộc; set.sprite có shape được chấp nhận nhưng thiếu ObjectRetriever; sprite.position field r/s được runtime đọc dù schema enum có thể loại chúng.

## Quy trình cập nhật contract

Khi engine thêm/sửa Effect:

1. Theo dispatch từ `Effect.js` tới `EffectHandlers`.
2. Theo handler tới strategy cụ thể, không dừng ở dispatcher.
3. Liệt kê key được đọc, key mặc định, type/subtype, điều kiện required/forbidden và kiểu value.
4. Đối chiếu conditional schema trong `scenario.schema.json`.
5. Cập nhật `effect-contracts.js`, validator và skeleton factory cùng một thay đổi.
6. Bổ sung case kiểm thử cho cấu hình hợp lệ, thiếu key, sai kiểu, sai subtype và sai tổ hợp.

## Kiểm thử Core

Studio có package scope ESM riêng để không thay đổi module mode của engine:

```bash
cd studio
npm test
```

Bộ test dùng `node:test` tích hợp sẵn, không cần cài dependency. Các nhóm test bao phủ expression tree, arity, template cycle, field contract của Effect, conditional keys, CMS payload shape, wrapper/inline boundary và static references của document.

`validateAll()` là validator tĩnh dành cho Builder Core, không thay thế việc chạy toàn bộ JSON Schema validator hoặc khởi tạo engine để kiểm thử hành vi trong runtime.
