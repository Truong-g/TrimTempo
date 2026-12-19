# TrimTempo

> Rút ngắn khoảng nghỉ và tăng tốc giọng nói trong file MP3, giữ nguyên cao độ. Chạy hoàn toàn trên trình duyệt.

TrimTempo là công cụ web nhỏ để làm gọn file voice (audio sách, podcast, bài giảng, voice-over): tự động rút ngắn những khoảng nghỉ quá dài, cho phép tăng tốc độ đọc mà giọng không bị "chipmunk", rồi xuất ra MP3 mới.

File của bạn **không bị upload đi đâu**: giải mã, xử lý và mã hóa đều diễn ra trên máy bạn.

## Tính năng

- **Rút ngắn khoảng lặng**: khoảng nghỉ dài hơn 0.5s được rút còn đúng 0.5s; khoảng nghỉ ≤ 0.5s giữ nguyên. Ngưỡng 0.5s và mức độ nhạy (dB) đều chỉnh được.
- **Tăng/giảm tốc độ giữ nguyên cao độ**: thanh trượt từ 0.5× đến 2.5× (thuật toán WSOLA), giọng giữ nguyên tông, chỉ nói nhanh hoặc chậm hơn.
- **Xem sóng âm**: các đoạn thừa bị cắt được tô đỏ để bạn kiểm tra trước khi xuất.
- **Nghe thử trực tiếp**: chỉnh tham số là bản xem trước tự cập nhật, nghe vừa tai rồi mới xuất.
- **Xuất MP3**: chọn bitrate 96–320 kbps, file tải về có tên `voice.mp3`.

## Cách dùng

1. Mở `index.html` bằng trình duyệt (Chrome, Edge, Safari, Firefox bản mới). Không cần cài đặt hay build.
2. Chọn hoặc kéo thả file MP3 vào khung.
3. Chỉnh **khoảng nghỉ tối đa** và **ngưỡng im lặng** cho đến khi các vùng đỏ trên sóng âm hợp lý.
4. Kéo **tốc độ** đến mức nghe vừa tai.
5. Chọn chất lượng và bấm **Xuất MP3**.

### Mẹo chỉnh ngưỡng im lặng

| Tình huống | Gợi ý |
|---|---|
| Có nhiều tiếng ồn nền nên nghỉ không bị cắt | Tăng ngưỡng (ví dụ -35 dB) |
| Cắt nhầm cả phần nói nhỏ | Giảm ngưỡng (ví dụ -50 dB) |

## Chạy local

Chỉ cần mở `index.html`. Nếu muốn chạy qua server:

```bash
npx serve .
# hoặc
python3 -m http.server 8000
```

## Deploy

Đây là site tĩnh, deploy lên Netlify, GitHub Pages, Vercel... đều được. Với Netlify: kéo thả cả thư mục vào app.netlify.com, hoặc dùng CLI:

```bash
npx netlify deploy --dir=. --prod
```

## Cấu trúc

```
.
├── index.html          # Giao diện
├── dsp.js              # Xử lý âm thanh: tìm khoảng lặng, cắt, WSOLA, mã hóa MP3/WAV
└── vendor/
    └── lame.min.js     # lamejs, bộ mã hóa MP3 (đã đóng gói sẵn, không cần CDN)
```

## Cách hoạt động

1. **Giải mã**: `AudioContext.decodeAudioData` đọc MP3 thành mẫu PCM.
2. **Tìm khoảng lặng**: tính RMS theo cửa sổ 10 ms, đoạn nào dưới ngưỡng dB là im lặng. Khoảng im lặng dài hơn mức tối đa thì bỏ phần giữa, giữ nửa đầu và nửa cuối để tổng còn đúng mức tối đa. Chỗ nối có fade 4 ms để không bị tiếng click.
3. **Đổi tốc độ**: WSOLA (Waveform Similarity Overlap-Add) cắt tín hiệu thành các khung ~32 ms chồng lấp, chọn điểm ghép có dạng sóng giống nhất rồi cộng chồng bằng cửa sổ Hann. Hai kênh stereo dùng chung điểm ghép nên không lệch pha.
4. **Mã hóa**: lamejs xuất MP3 ngay trong trình duyệt.

## Giới hạn

- File rất dài (hàng giờ) sẽ tốn RAM và mất vài giây mỗi lần đổi tốc độ, vì toàn bộ xử lý nằm ở trình duyệt.
- Tốc độ quá cao (trên khoảng 2×) có thể nghe hơi "máy", đây là giới hạn chung của các phương pháp time-stretch.
- Kết quả được mã hóa lại thành MP3 nên có hao hụt chất lượng rất nhỏ so với bản gốc.
- Ngưỡng im lặng là cố định cho cả file, không tự thích ứng theo từng đoạn.

## Công nghệ

HTML, JavaScript thuần, Web Audio API, [lamejs](https://github.com/zhuker/lamejs) (LGPL).

## Giấy phép

Chưa chọn. Thêm file `LICENSE` (ví dụ MIT) trước khi công khai. Lưu ý `vendor/lame.min.js` thuộc giấy phép LGPL của lamejs.
