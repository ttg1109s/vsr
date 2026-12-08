# VSR Studio

Studio là lớp biên tập scenario độc lập với runtime engine. Giai đoạn đầu chỉ xây builder core; UI, preview và tích hợp engine được để ở các lớp phía trên.

## Phạm vi hiện tại

- Mô hình hóa Requirement dưới dạng cây biểu thức JSON.
- Mô hình hóa Effect dưới dạng danh sách Runnable có thứ tự.
- Kiểm tra cấu trúc, các loại runtime đã biết và tham chiếu template.
- Chuẩn hóa dữ liệu đầu vào mà không tự ý thay đổi semantics của engine.

## Cấu trúc

```
studio/
  README.md
  builder/
    core/
      index.js
      diagnostics.js
      json.js
      registry.js
      document.js
      requirement.js
      effect.js
```

## Nguyên tắc

1. JSON scenario của engine là định dạng trao đổi chuẩn; Studio không tạo một format scenario song song.
2. JSON Schema kiểm tra hợp đồng dữ liệu; runtime capability registry mô tả handler thực sự có trong engine. Hai nguồn này phải được đối chiếu, không được coi là đồng nhất.
3. Requirement là cây biểu thức có thể lồng; Effect là chuỗi Runnable tuần tự. Không gộp hai mô hình.
4. Validation ở core là validation tĩnh. Không mô phỏng kết quả Requirement hay thực thi Effect vì các việc đó phụ thuộc runtime state.
5. Mọi lỗi có path ổn định theo JSON path để UI sau này có thể định vị trường dữ liệu.
6. Không tự động sửa hoặc xóa dữ liệu không nhận diện được. Ưu tiên cảnh báo tương thích hơn là âm thầm làm mất dữ liệu.

## API ban đầu

Import từ `studio/builder/core/index.js`. Các hàm validate trả về `{ valid, diagnostics }`; chúng không ném lỗi với dữ liệu người dùng không hợp lệ.
