# 每週派工（work_dispatch）

| meta | value |
|------|-------|
| version | **v3.33（2026-12-17；主編已同意 W1214）** |
| 本週區間 | **2026-12-14 → 2026-12-27**（[WEEK_20261214](./WEEK_20261214.md) **v1.1**；主編已同意） |
| 上週區間 | 2026-12-07 → 2026-12-13（[WEEK_20261207](./WEEK_20261207.md) **v1.3**；已結算） |
| 上游 | [ROADMAP_OUTLINE](../roadmap/ROADMAP_OUTLINE.md) **v1.37** |

---

## 0. 先看這裡

| 你想知道 | 打開 |
|----------|------|
| **我這週要交什麼** | 下表 **1214** |
| 這週全隊／驗收 | [WEEK_20261214.md](./WEEK_20261214.md)、[ACCEPT_1214](./aaaaa/1214/ACCEPT_1214.md) |
| **檔案鎖** | [WEEK_20261214.md](./WEEK_20261214.md) §2.2 |
| L1 API／詞彙 | [`/dev/l1-contract-lab`](../aaaaa/dev/USAGE_l1_contract_lab.md)、[LAB 指南](./aaaaa/1018/LAB_l1_contract_guide.md) |

### 本週（12/14–12/27｜四個畫面缺口）

| code | 工單 | 一句話 |
|------|------|--------|
| [toby](./toby/1214/) | [T1](./toby/1214/W1214-T1_depot_and_source_item.md) | 運作中旗標、存貨口、源頭物品代號 |
| [MBD](./MBD/1214/) | [M1](./MBD/1214/W1214-M1_source_item_and_region_menu.md) | 源頭圖示、區域選單 |
| [harry](./harry/1214/) | [H1](./harry/1214/W1214-H1_assigned_issues.md) | #110、#109 |
| [paper](./paper/1214/) | [P1](./paper/1214/W1214-P1_issue_109.md) | #109，不寫程式 |
| [goodmorning](./goodmorning/1214/) | [G1](./goodmorning/1214/W1214-G1_issue_111.md) | #111 |
| [azure9572](./azure9572/1214/) | [Z1](./azure9572/1214/W1214-Z1_power_range.md) | 供電範圍加分可續 |
| [shirone](./shirone/1214/) | [S0](./shirone/1214/W1214-S0_pause.md) | 不派 |
| [aaaaa](./aaaaa/1214/) | [A0](./aaaaa/1214/W1214-A0_dispatch.md) | 這批工單 |
| [dernoson](./dernoson/1214/) | [D0](./dernoson/1214/W1214-D0_gate.md) | 守閘 |
| [casey](./casey/README.md) | — | **已退出，不再派工** |

上週工單在各人的 `1207/`。怎麼驗：[ACCEPT_1214](./aaaaa/1214/ACCEPT_1214.md)。主編已同意 [CONFIRM_1214](./aaaaa/1214/CONFIRM_1214.md)（[#112](https://github.com/dernoson/endfield-playground/pull/112)）。

---

## 1. 定案摘要（全員）

1. **驗收標竿＝2026-12-27。** 現場勾選未回寫，M4 不標全過
2. **harry** 認領已完成的畫線、選取、旋轉、埠熱區。本週整理接口，並做頂欄
3. **toby** 本週不重做管線。新的獨立工作後續再派
4. **shirone** 整理一套 `MachineCard`，並能關閉選取。**paper** 交頂欄與關閉的稿
5. **MBD** 本週不改連接預覽。**azure** 加分：供電範圍純函式，不進 POC
6. **goodmorning** 本週不派。**dernoson** 守閘。**aaaaa** 交工單，供電函式不接，先看底層 POC
7. **avery、casey** 不派工

---

## 2. 目錄

`1214/`＝本週（12/14–12/27）；`1207/`／`1130/`／`1123/`／…＝封存。

---

## 3. 本週狀態

| 檔 | 狀態 |
|----|------|
| WEEK_20261214 | **v1.1**（主編已同意 #112） |
| WEEK_20261207 | **v1.3**（已結算。#108 已合） |
| ROADMAP_OUTLINE | **v1.37**（主編已同意 #112） |
