ỨNG DỤNG ĐIỂM DANH BÓNG CHUYỀN HƠI – V4 SỬA LỖI LƯU ẢNH

SỬA LỖI
- Sửa lỗi chính: input name="id" đã làm form.id tham chiếu vào ô ẩn thay vì mã form. Đổi sang form.getAttribute("id") để bấm Lưu thay đổi hoạt động.
- Có thể lưu ảnh thành viên trước, ngay cả khi model nhận diện không tải được / ảnh không nhận diện được. Nếu chưa có đặc trưng khuôn mặt, biểu mẫu thông báo rõ "Đã lưu ảnh - chưa nhận diện"; thành viên này chưa được phép điểm danh bằng khuôn mặt.
- Lỗi lưu localStorage không còn bị bỏ qua và không báo lưu thành công sai.
- Hiển thị tiến trình, lỗi trực tiếp dưới biểu mẫu; tránh mất thông báo khi tải model lâu.
- Nén ảnh thu nhỏ để tránh đầy bộ nhớ và giới hạn payload Supabase.

THỬ TRÊN MÁY: mở Ban_TEST_Tren_May.html trong Chrome/Edge. Lưu ý dữ liệu test chỉ ở máy.
GITHUB: thay index.html, app.js, styles.css; GIỮ config.js đã điền khóa Supabase. Nếu chưa chạy SQL và Edge Function từ phiên bản trước, chúng vẫn cần thiết để đồng bộ nhiều điện thoại.

KHÔNG CẦN chạy lại SQL nếu hệ thống V3 đã có bảng tap_members và Edge Function tap-checkin hoạt động.
LƯU Ý: Đây vẫn là bản kiểm thử; không bảo vệ chống điểm danh bằng ảnh/video giả hoặc GPS giả.
