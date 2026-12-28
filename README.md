# Tên đường kể chuyện

Trang bản đồ tĩnh: bấm vào một con đường ở Hà Nội, TP.HCM (hay bất kỳ đâu ở Việt Nam) để xem tên đường mang tên người hay sự kiện nào, và những tỉnh, thành khác có đường cùng tên.

Trang: https://tuongphanbase.github.io/ten-duong/

## Có gì trên trang

- **Bấm một con đường:** tên đường mang tên ai, tóm tắt Wikipedia, các tỉnh có đường cùng tên.
- **Tô màu theo loại nhân vật:** vua chúa, tướng lĩnh, nhà văn nghệ sĩ, nhà khoa học, chính khách, nhân vật khác, sự kiện; bật tắt từng loại, lọc đường mang tên phụ nữ, số liệu mỗi thành phố. Loại được đoán tự động từ mô tả và nghề nghiệp trên Wikidata.
- **Dòng thời gian:** bấm một thế kỷ để chỉ sáng các đường của thời kỳ đó.
- **Đố vui** (`quiz.html`): đoán tên đường từ ảnh và mô tả, viết kiểu ES5 để chạy trên trình duyệt Kindle.
- **Nối với [Bản đồ chữ Nôm](https://tuongphanbase.github.io/ban-do-chu-nom/):** bấm một con đường liên quan tới đình chùa trên bản đồ đó (trùng tên người hay tên nơi, người ghi tay, hoặc chỉ ở gần trong 500 m) thì thấy nơi đó, kèm lý do và nhãn "chưa kiểm". Danh sách lấy từ tệp `lien-ket.json` của trang kia, đọc một lần mỗi lượt xem. Trang kia cũng mở thẳng một con đường ở đây bằng địa chỉ `?w=<mã đường>&ll=<vĩ độ>,<kinh độ>` (ll để chọn đúng đoạn khi một tên đường có nhiều đoạn ở xa nhau).
- **Góp sửa:** chỗ khớp tự động có nút mở trình sửa OpenStreetMap để thêm thẻ `name:etymology:wikidata`.

## Dữ liệu lấy từ đâu

Hà Nội và TP.HCM dùng dữ liệu dựng sẵn trong thư mục `data/`: workflow `Build street data` chạy mỗi tuần (2:23 sáng thứ Hai giờ Việt Nam), gọi Overpass 3 lần (mỗi thành phố một lần, cả nước một lần để gom tên đường theo tỉnh, nghỉ 60 giây giữa các lần) và gọi Wikipedia, Wikidata theo lô 50 tên, có ghi User-Agent của dự án. Nếu số đường quá ít thì không ghi đè dữ liệu cũ. Ngoài hai thành phố này, trang lấy trực tiếp lúc bấm như cũ.

Khi bấm vào đường trong dữ liệu dựng sẵn, trang chỉ gọi thêm Wikipedia để lấy đoạn tóm tắt. Kết quả được nhớ trong trình duyệt 7 ngày để đỡ gọi lại. Mỗi lời gọi có thời hạn chờ (OpenStreetMap 30 giây, tìm cả nước 130 giây, Wikidata và Wikipedia 15 giây), mỗi lần gọi tối đa hai máy chủ Overpass, và bấm chỗ khác thì lời gọi cũ bị huỷ.

| Phần | Nguồn | Giấy phép |
|---|---|---|
| Nền bản đồ, hình và tên con đường, đường cùng tên ở tỉnh khác | OpenStreetMap qua Overpass API | ODbL, © những người đóng góp OpenStreetMap |
| Tên đường mang tên ai, năm sinh mất, mô tả ngắn | Wikidata | CC0 |
| Đoạn tóm tắt và ảnh nhỏ | Wikipedia tiếng Việt (REST API) | CC BY-SA 4.0 (ảnh theo giấy phép riêng của từng ảnh trên Wikimedia Commons) |

## Phần nào là tự động, phần nào đã kiểm

- **Gắn sẵn trong OpenStreetMap:** nếu con đường có thẻ `name:etymology:wikidata`, trang dùng đúng mục Wikidata đó. Thẻ này do người đóng góp OSM gắn tay.
- **Khớp tự động theo tên, chưa kiểm:** nếu không có thẻ, bản dựng sẵn tìm bài Wikipedia tiếng Việt trùng tên (không tính trang định hướng), rồi mới tìm trên Wikidata. Trang lấy trực tiếp thì bỏ chữ "Phố", "Đường", "Đại lộ" rồi tìm phần còn lại trên Wikidata, ưu tiên người, rồi sự kiện, loại địa danh và chính con đường. Cách này có thể chọn nhầm người trùng tên, nên trang ghi rõ nhãn "chưa kiểm" và liệt kê vài ứng viên khác.
- **Đường cùng tên:** chỉ tìm khi bấm nút, vì truy vấn cả nước nặng. Đếm các đoạn đường trong OSM có cùng tên (bỏ qua tiền tố), chia theo tỉnh, thành cấp 1 của OSM. Số đoạn không phải số con đường, vì một con đường thường gồm nhiều đoạn.

Không có dữ liệu nào được biên tập tay trong repo này.

## Chạy và kiểm thử

Trang không cần build. Mở `index.html` qua một máy chủ tĩnh bất kỳ (ví dụ `python3 -m http.server`).

```
npm test
```

Kiểm thử dùng `node:test`, không cần cài gói nào.
