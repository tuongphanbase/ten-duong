# Tên đường kể chuyện

Trang bản đồ tĩnh: bấm vào một con đường ở Hà Nội, TP.HCM (hay bất kỳ đâu ở Việt Nam) để xem tên đường mang tên người hay sự kiện nào, và những tỉnh, thành khác có đường cùng tên.

Trang: https://tuongphanbase.github.io/ten-duong/

## Dữ liệu lấy từ đâu

Mọi dữ liệu được trình duyệt lấy trực tiếp lúc bấm, không có bản sao trong repo, nên luôn theo bản mới nhất của nguồn. Kết quả được nhớ trong trình duyệt 7 ngày để đỡ gọi lại. Mỗi lời gọi có thời hạn chờ (OpenStreetMap 30 giây, tìm cả nước 130 giây, Wikidata và Wikipedia 15 giây), mỗi lần gọi tối đa hai máy chủ Overpass, và bấm chỗ khác thì lời gọi cũ bị huỷ.

| Phần | Nguồn | Giấy phép |
|---|---|---|
| Nền bản đồ, hình và tên con đường, đường cùng tên ở tỉnh khác | OpenStreetMap qua Overpass API | ODbL, © những người đóng góp OpenStreetMap |
| Tên đường mang tên ai, năm sinh mất, mô tả ngắn | Wikidata | CC0 |
| Đoạn tóm tắt và ảnh nhỏ | Wikipedia tiếng Việt (REST API) | CC BY-SA 4.0 (ảnh theo giấy phép riêng của từng ảnh trên Wikimedia Commons) |

## Phần nào là tự động, phần nào đã kiểm

- **Gắn sẵn trong OpenStreetMap:** nếu con đường có thẻ `name:etymology:wikidata`, trang dùng đúng mục Wikidata đó. Thẻ này do người đóng góp OSM gắn tay.
- **Khớp tự động theo tên, chưa kiểm:** nếu không có thẻ, trang bỏ chữ "Phố", "Đường", "Đại lộ" rồi tìm phần còn lại trên Wikidata, ưu tiên người, rồi sự kiện, loại địa danh và chính con đường. Cách này có thể chọn nhầm người trùng tên, nên trang ghi rõ nhãn "chưa kiểm" và liệt kê vài ứng viên khác.
- **Đường cùng tên:** chỉ tìm khi bấm nút, vì truy vấn cả nước nặng. Đếm các đoạn đường trong OSM có cùng tên (bỏ qua tiền tố), chia theo tỉnh, thành cấp 1 của OSM. Số đoạn không phải số con đường, vì một con đường thường gồm nhiều đoạn.

Không có dữ liệu nào được biên tập tay trong repo này.

## Chạy và kiểm thử

Trang không cần build. Mở `index.html` qua một máy chủ tĩnh bất kỳ (ví dụ `python3 -m http.server`).

```
npm test
```

Kiểm thử dùng `node:test`, không cần cài gói nào.
