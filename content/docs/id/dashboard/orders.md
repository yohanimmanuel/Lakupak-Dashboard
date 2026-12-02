---
title: Pesanan
description: Daftar pesanan B2B, harga per retailer, harga aman pembeli, pemenuhan, dan ekspor.
section: Dashboard
module: dashboard
order: 14
---

**Orders Management** melacak pesanan B2B dan manual dari konfirmasi hingga pengiriman dan pembayaran. Baris pesanan juga menjadi bukti penetrasi asortimen: produk mana yang sudah menjangkau retailer mana, dan di mana masih ada celah.

Jalur: **Orders** (`/orders`). Detail: `/orders/details/{orderId}`.

Saat membuat atau mengedit, **Customer Information** menyertakan pencarian klien (cari toko atau pemilik) agar retailer yang tepat bisa dilampirkan dengan cepat.

## Kartu ringkasan

| Kartu | Arti |
|------|------|
| **Total Orders** | Jumlah pesanan + tren bulan |
| **Total Sales** | Pendapatan (mata uang akun) |
| **Revenue Collected** | Pendapatan pesanan lunas |
| **Pending Revenue** | Total belum dibayar |
| **Delivery Success** | Persentase status Delivered |

## Daftar pesanan

### Tindakan halaman

| Tindakan | Fungsi |
|----------|--------|
| **Refresh** | Muat ulang data pesanan |
| **Archived Orders** | Lihat dan batalkan arsip |
| **Export Data** | Unduh pesanan ke XLSX |

### Peta pengiriman

**Live Delivery Tracking** menampilkan pengiriman aktif dengan **In Transit**, **Delivered**, **Pending**. Klik marker untuk detail. Kosong: **No active deliveries**.

### Filter tabel

- **Tab status:** All, Pending, Confirmed, Packed, Shipped, Delivered, Failed, Cancelled, Returned
- **Pencarian:** ID pesanan, pembeli, nomor resi
- **Payment:** All, Unpaid, Paid
- **Delivery method:** All Methods, Self Pickup, Seller/Distributor Delivery, Buyer-arranged Courier

**Kolom:** Order, Date, Buyer, Status, Total, Items, Delivery, Tracking, Payment, Actions.

**Paginasi:** 8 baris per halaman. Kosong: **No orders recorded**.

### Aksi massal

- **Archive Orders** untuk baris terpilih
- **Delete Cancelled** (hanya status **Cancelled**)

## Detail pesanan

### Status dan pembayaran

Ubah **order status:** Pending, Confirmed, Packed, Shipped, Delivered, Failed, Cancelled, Returned.

**Payment status:** Unpaid atau Paid. Pemenuhan dan pembayaran berjalan terpisah. Jalur dari pemesanan sampai tiap status ada di **Alur pemesanan, status, dan pembayaran** di bawah.

### Harga di pesanan pembelian

Setiap baris menyimpan harga dari checkout. Perubahan katalog atau harga segmen kemudian tidak menulis ulang pesanan itu.

Saat checkout, baris dimulai dari harga segmen pasar pembeli: harga varian untuk **saluran utama** mereka. Jika mereka belum punya saluran utama, atau saluran itu tidak punya harga segmen, baris memakai harga jual bawaan varian. Sub-saluran dan rincian outlet tidak memilih harga lain.

Tarif klien (persen, nominal tetap, atau Buy X Get Y) dihitung untuk retailer itu di pesanan pembelian, di atas harga awal itu. Anda melihatnya di halaman detail. Pembeli belum melihatnya sampai Anda membukanya.

**Harga aman pembeli**

- **Send pricing to buyer** menulis harga pesanan pembelian, menampilkan diskon dan kuantitas gratis, lalu memberi tahu pembeli. **Send pricing update** melakukan hal yang sama setelah Anda mengubah baris. Setiap baris harus punya harga sebelum dikirim.
- Jika suatu baris belum punya harga, total menampilkan **Pending price**. Total baris nol adalah baris yang benar-benar gratis hanya setelah harga dikirim.
- Pengaturan perusahaan **Show discounted price when buyers submit a PO** (Settings → Distributor Operations) adalah pengecualian. Jika aktif, pembeli melihat tarif klien begitu mereka mengirim. Jika mati, mereka tetap pada harga segmen atau harga bawaan sampai Anda mengirim harga.

### Cara pembeli membeli dengan harga segmen

1. Pembeli mendaftar di Marketplace. Saluran utama mereka kosong, jadi kartu memakai harga jual bawaan, sampai Anda mengisi saluran dan menyetujui akses.
2. Anda mengisi **Business type (main channel)** pada pembeli. Marketplace memperbarui harga katalog pembeli itu.
3. Pembeli membuka produk yang diterbitkan. Varian menampilkan harga segmen untuk saluran utama itu, atau harga jual bawaan jika saluran tidak punya harga segmen.
4. Pembeli menambahkan varian ke keranjang dan membuat pesanan. Baris menyimpan harga pada saat itu.
5. Tarif klien pribadi, jika ada, tetap tersembunyi sampai **Send pricing to buyer**, kecuali **Show discounted price when buyers submit a PO** aktif.

Badge **Discount** atau **Promotion** (Buy X Get Y) bisa muncul di baris. Kuantitas gratis dihitung **Before MOQ** atau **After MOQ**, sesuai aturan yang tersimpan pada tarif. **After MOQ** tidak memberi kuantitas gratis jika kuantitas pesanan sama dengan minimum produk.

### Pemenuhan

Modal **Edit Order:** alamat, kontak, **Delivery Method**, nomor resi, POD untuk **Delivered**, **Received**, atau **Returned**.

**Metode pengiriman:** Self Pickup, Seller/Distributor Delivery, Buyer-arranged Courier.

### Tautan pembeli

Nama pembeli menuju profil **Clients → Buyers**, atau halaman pembeli terhapus jika sudah dihapus.

## Alur pemesanan, status, dan pembayaran

Pembeli dan salesman membuat jenis pesanan yang sama. Pesanan masuk ke daftar ini, ke profil pembeli, dan, jika salesman yang membuatnya, ke pesanan agen itu. Anda memenuhinya di sini. Marketplace hanya menampilkan tahap yang sedang dijalani pembeli.

Stok dicek saat pesanan dibuat, termasuk pieces gratis dari tarif Buy X Get Y, jadi pesanan tidak bisa meminta lebih banyak pieces daripada yang tersedia. Stok baru dicadangkan saat pesanan meninggalkan **Pending**.

### Siapa yang membuat pesanan

**Pembeli, di Marketplace**

1. Pembeli membuka katalog yang Anda terbitkan. Kartu memakai harga segmen saluran utama mereka, atau harga jual bawaan varian jika saluran itu tidak punya harga segmen.
2. Mereka checkout dengan alamat, ketentuan bayar (**Bank Transfer** atau **Cash on Delivery**), dan metode kirim: **Self Pickup**, **Seller/Distributor Delivery**, atau **Buyer-arranged Courier**. Ongkos kirim disepakati dengan Anda. Checkout tidak menagihnya.
3. **Place Order** membuat pesanan **Pending** dan **Unpaid**. Setiap baris menyimpan harga saat itu. Tarif klien pribadi tetap tersembunyi sampai Anda **Send pricing to buyer**, kecuali **Show discounted price when buyers submit a PO** aktif.
4. Selama pesanan masih **Pending** dan **Unpaid**, pembeli bisa menambahkan produk Anda ke pesanan yang sama.
5. Pembeli bisa membatalkan selama status **Pending** atau **Confirmed**.

**Salesman, di Marketplace, untuk satu klien**

1. Salesman masuk dan memilih pembeli yang ditugaskan. Pesanan tidak bisa dibuat sebelum klien dipilih.
2. Pesanan dicatat atas nama pembeli itu. Nama toko, pemilik, telepon, dan alamat diambil dari data pembeli. Harga dihitung untuk pembeli itu: harga segmen atau bawaan, lalu tarif pribadi jika ada.
3. Pesanan dibuat **Pending** dan **Unpaid**. Ketentuan bayar memakai **Cash on Delivery** kecuali ketentuan lain dipilih.
4. Salesman hanya bisa menambah produk selama pesanan **Pending** dan **Unpaid**, dan hanya dari katalog Anda.
5. Salesman bisa membatalkan selama **Pending** atau **Confirmed**, dan hanya untuk klien yang sedang dipilih di sesinya.

**Anda, dari layar ini**

Pesanan manual memakai status yang sama. Jika Anda menyimpannya sudah **Confirmed** atau lebih lanjut, stok dicadangkan saat pesanan dibuat.

### Status, berurutan

| Status | Yang terjadi |
|--------|----------------|
| **Pending** | Pesanan masuk dan menunggu Anda. Stok belum dicadangkan. Pembeli masih bisa menambah produk selama pembayaran juga **Unpaid**, dan bisa membatalkan. |
| **Confirmed** | Anda menerima pesanan. Waktu terima disimpan. Stok dicadangkan, termasuk pieces gratis. Pembeli dan salesman masih bisa membatalkan. Pembatalan mengembalikan pieces yang dicadangkan. |
| **Packed** | Barang disiapkan. Stok tetap tercadangkan. Driver bisa memulai pengiriman dari sini, atau melaporkan gagal. |
| **Shipped** | Pesanan dalam perjalanan. Anda atau driver mengisi ini dari **Packed**. Stok tetap tercadangkan. Pembeli baru bisa menandai diterima setelah **Delivered**, jadi **Order Received** belum bisa dipakai di sini. |
| **Delivered** | Barang sampai. Waktu terkirim disimpan. Driver menyelesaikan ini dengan bukti pengiriman. Stok tetap tercadangkan. Pembeli sekarang bisa mengonfirmasi terima, menilai pesanan, atau mengajukan retur. |
| **Received** | Pembeli, atau salesman untuk klien itu, mengonfirmasi barang sudah di tangan. Ini hanya boleh dari **Delivered**, dan waktu terima disimpan. Anda diberi tahu. Stok tetap tercadangkan. Anda juga bisa mengisi status ini sendiri. |
| **Failed** | Pengiriman tidak selesai. Driver bisa mengisi ini dari **Packed** atau **Shipped** dan mencatat alasan. Stok yang dicadangkan dikembalikan. |
| **Cancelled** | Pesanan berhenti. Pembeli, salesman untuk klien itu, dan Anda hanya bisa membatalkan dari **Pending** atau **Confirmed**. Alasannya disimpan. **Pending** tidak pernah mencadangkan stok. **Confirmed** melepas cadangan. |
| **Returned** | Retur diterima, atau Anda mengisi status ini. Menerima permintaan retur pembeli tidak mengembalikan pieces dengan sendirinya. Di riwayat retur pembeli Anda memilih apakah pieces itu kembali ke stok jual. Mengisi **Returned** langsung pada pesanan melepas cadangan. Jika ada driver, Anda mengonfirmasi barang sudah kembali setelah driver mengambilnya. |

Marketplace mengelompokkan pesanan yang sama untuk pembeli:

| Daftar pembeli | Pesanan di daftar itu |
|----------------|------------------------|
| **To Pay** | **Pending** |
| **To Ship** | **Confirmed**, **Packed** |
| **To Receive** | **Shipped** |
| **Completed** | **Delivered**, **Received** |
| **Return/Refund** | **Returned** |
| **Cancelled** | **Cancelled** |

**Failed** tetap di daftar Orders Anda. Itu hasil pengiriman, bukan tab pembelian pembeli.

### Pembayaran

Pembayaran **Unpaid** atau **Paid**. Status ini tidak berubah saat pesanan dikemas, dikirim, atau sampai. **Revenue Collected** adalah pendapatan pesanan lunas. **Pending Revenue** adalah total pesanan yang belum lunas.

| Langkah | Yang terjadi |
|---------|----------------|
| Checkout | Pembeli memilih **Bank Transfer** atau **Cash on Delivery**. Pesanan tetap **Unpaid**. Pesanan salesman memakai **Cash on Delivery** kecuali ketentuan lain dipilih. |
| Transfer bank | Pembeli, atau salesman untuk klien itu, mengirim bukti bayar (foto atau PDF). Anda diberi tahu. Pesanan tetap **Unpaid** sampai Anda menandai **Paid**. Otomasi bisa menandai lunas dari bukti itu. |
| Bayar di tempat | Penagihan terjadi bersama pembeli. Tandai **Paid** setelah uang diterima. Pengiriman sendiri tidak melakukan ini. |
| Tandai **Paid** | Jumlah terbayar menjadi total pesanan, dan waktu lunas disimpan. Jumlah sebagian membuat pesanan tetap **Unpaid** sampai menutupi total. |
| Tandai **Unpaid** | Jumlah terbayar dan waktu lunas dikosongkan. |
| Profil pembeli | Tunggakan di pembeli mengikuti jumlah terbayar terhadap total pesanan. |

Pesanan yang dibatalkan tidak bisa menerima bukti bayar. Pesanan yang sudah **Paid** tidak bisa dibayar lagi.

### Retur

Retur mengembalikan barang dan mencatat kredit. Ini terpisah dari pembatalan. Batal hanya boleh saat pesanan **Pending** atau **Confirmed**. Retur dimulai setelah pembeli menerima barang.

**Siapa yang bisa mengajukan.** Pembeli, atau salesman untuk klien yang sedang dipilih, memakai **Return/Refund** setelah pesanan **Received**. Pada pesanan **Delivered** tombolnya terlihat dan belum bisa dipakai sampai penerimaan dikonfirmasi. Pesanan harus **Delivered**, **Received**, atau sudah **Returned**.

**Yang mereka kirim.**

1. Mereka memilih baris yang dikembalikan. Jumlah memakai tipe stok yang dijual produk itu, misalnya Pieces, Box, atau Carton, dan tidak boleh lebih banyak pieces daripada yang dipesan pada baris itu.
2. Mereka memilih alasan: barang salah, rusak, tidak sesuai deskripsi, berubah pikiran, pengiriman terlambat, atau lainnya. Catatan bersifat opsional.
3. Minimal satu foto bukti wajib, paling banyak lima.
4. Permintaan tersimpan sebagai **Pending**. Status pesanan belum berubah. Anda dan pembeli diberi tahu.

**Kredit.** Setiap unit yang dikembalikan dihitung dari harga per piece pada baris itu, dikali pieces pada tipe stok yang dipilih. Permintaan menyimpan total kredit. Saat Anda menerima, kredit itu ditulis pada pesanan. **Return information** dan ringkasan pesanan menampilkan **Return credit** dan jumlah bersih setelah kredit. Total pesanan semula dan status **Unpaid** / **Paid** tetap seperti semula. Kredit ini adalah catatan uang yang dikembalikan.

**Keputusan Anda.** Pada pesanan, di **Return information**:

| Keputusan | Yang terjadi |
|-----------|----------------|
| **Accept return** | Permintaan menjadi **Accepted**. Pesanan menjadi **Returned**, dengan waktu dan alasan retur. Setiap baris ditulis ke riwayat retur pembeli: produk, jumlah, tipe stok, kredit, dan alasan. Stok belum dikembalikan pada langkah ini. |
| **Reject return** | Permintaan menjadi **Rejected**. Status pesanan tetap. Pembeli diberi tahu. |

Satu pesanan bisa menyimpan lebih dari satu permintaan. Anda memutuskan masing-masing sendiri. Menerima permintaan itulah yang memindahkan pesanan ke **Returned**. Mengisi **Returned** sendiri, tanpa permintaan yang diterima, langsung melepas stok yang dicadangkan. Permintaan yang diterima tidak melakukan itu.

**Barang kembali.** Mengonfirmasi barang secara fisik sudah kembali tidak mengubah stok produk.

- Jika ada driver, driver mengambil retur dari pembeli lebih dulu dan bisa melampirkan foto bukti. Anda diberi tahu. Setelah itu Anda mengonfirmasi **Yes, return items received**.
- Jika tidak ada driver, Anda mengonfirmasi penerimaan begitu barang sudah kembali kepada Anda.

**Stok.** Pada pembeli, di **Return History**, setiap baris yang diterima punya **Update Stock**. Centang lalu simpan untuk menambahkan pieces itu kembali ke stok jual. Biarkan tidak dicentang agar pieces tetap di luar stok jual. Menghapus centang pada baris yang sudah dikembalikan ke stok akan mengeluarkan pieces itu lagi. Ini sama dengan **Update Stock** pada penerimaan supplier: riwayat tetap, stok bergerak hanya saat Anda memintanya.

### Ujung ke ujung

1. Terbitkan produk, isi harga saluran utama, dan tambahkan tarif klien jika retailer itu memilikinya.
2. Pembeli atau salesman membuat pesanan. Pesanan masuk ke sini sebagai **Pending** dan **Unpaid**. Kirim harga saat pembeli harus melihat tarif pribadi dan kuantitas gratis.
3. Konfirmasi pesanan. Stok dicadangkan.
4. Kemas, kirim, dan antar. Driver memindahkan **Packed** ke **Shipped**, lalu **Shipped** ke **Delivered** dengan bukti pengiriman, atau ke **Failed** jika pengantaran tidak selesai.
5. Pembeli mengonfirmasi **Received**.
6. Tandai **Paid** setelah transfer diverifikasi atau uang tunai diterima. Tunggakan di profil pembeli mengikuti jumlah itu.
7. Setelah pembeli mengonfirmasi **Received**, mereka bisa mengajukan retur. Menerimanya mengisi **Returned** dan mencatat kredit. Pengembalian ke stok jual adalah pilihan terpisah di riwayat retur pembeli. Langkahnya ada di **Retur** di atas.

## Arsip dan ekspor

Modal **Archived Orders:** **View**, **Unarchive**, **Close**.

**Export:** Order ID, Buyer, Order Date, Status, Payment Status, Items, Total Amount, Delivery Method, Tracking Number.

Tidak ada impor pesanan dari layar ini.

## Tautan terkait

| Tujuan | Ke |
|--------|-----|
| Profil pembeli | [Klien](/id/docs/dashboard/clients) |
| Tarif klien | [Penawaran](/id/docs/dashboard/offers) |
| Sakelar harga pembeli | [Pengaturan](/id/docs/dashboard/settings) |
| Marketplace pembeli | [Ringkasan Marketplace](/id/docs/marketplace/overview) |

## Tindakan CRUD dan hasil sistem

| Tindakan | Hasil sistem |
|---|---|
| Buat pesanan manual / terima PO marketplace | Menghubungkan pembeli dan baris varian; menyimpan detail produk, jumlah, dan harga saat pemesanan. |
| Ubah pesanan | Memperbarui baris, pengiriman, kontak, resi, dan status yang diizinkan; perubahan stok memakai ID varian terkait, bukan hanya nama. |
| Ubah status / pembayaran | Memperbarui pelaporan pemenuhan dan pembayaran secara terpisah. |
| Kirim harga / pembaruan harga | Membuka tarif klien pribadi dan kuantitas gratis bagi pembeli serta mengirim notifikasi. Sampai saat itu pembeli tetap pada harga segmen atau bawaan, kecuali sakelar Pengaturan menampilkan tarif saat pesanan dikirim. |
| Archive / Unarchive | Mengeluarkan atau mengembalikan pesanan dari daftar aktif tanpa menghapus informasi historis. |
| Delete Cancelled | Hanya pesanan Cancelled yang memenuhi syarat; arsip bukan penghapusan. |

**Cari pesanan:** ID, pembeli, resi, dan nama produk jika tersedia. Snapshot produk dan varian mempertahankan arti transaksi lama setelah katalog berubah.
