package com.tx.common.filter;

import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.BitSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.streaming.SXSSFSheet;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.jsoup.parser.Parser;

/**
 * 2026-12-02: HTML 표(엑셀용 JSP 출력)를 글자 단위로 받아 바로 .xlsx 행으로 옮겨 쓰는 변환기.
 *
 * <ul>
 * <li>tr → 행, td/th → 칸, colspan/rowspan → 병합, br → 칸 안 줄바꿈. 여러 table 은 이어서 같은 시트에.</li>
 * <li>style·script·주석 안의 글자와 칸 밖의 글자는 버림.</li>
 * <li>td 값이 순수 숫자면 숫자 칸(소수 자릿수 표시 유지), 앞자리 0(예: 0040)·th 는 글자 칸.</li>
 * <li>SXSSF(행을 임시 파일로 흘려 씀)라 5만 행 상세 엑셀도 메모리를 적게 씀.</li>
 * </ul>
 */
public class HtmlTableXlsxWriter {

	private static final int WINDOW_ROWS = 200;
	private static final int WIDTH_SAMPLE_ROWS = 2000;
	private static final int MAX_COL_CHARS = 60;

	private static final Pattern NUMBER = Pattern.compile("-?(0|[1-9][0-9]{0,14})(\\.([0-9]{1,10}))?");
	private static final Pattern ATTR = Pattern.compile(
			"([a-zA-Z_:][-a-zA-Z0-9_:.]*)\\s*(?:=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s\"'>]+)))?");
	private static final Pattern WS = Pattern.compile("[ \\t\\r\\n\\f\\u00a0]+");
	private static final char BR_MARK = '\u0001';

	private final SXSSFWorkbook wb;
	private final SXSSFSheet sheet;

	// ── 글자 읽기 상태 ──
	private enum Mode { TEXT, TAG, SKIP_RAW }
	private Mode mode = Mode.TEXT;
	private final StringBuilder tagBuf = new StringBuilder();
	private String skipUntil; // style / script 닫는 태그
	private final StringBuilder rawSkipTail = new StringBuilder();

	// ── 표 상태 ──
	private int rowIdx = -1;
	private boolean rowOpen = false;
	private int colIdx = 0;
	private Row row;
	private boolean inCell = false;
	private boolean cellHeader;
	private int cellColspan;
	private int cellRowspan;
	private boolean cellText;
	private boolean cellTitle;
	private final StringBuilder cellBuf = new StringBuilder();
	/** rowspan 으로 아래 행에서 이미 차지된 칸 */
	private final TreeMap<Integer, BitSet> occupied = new TreeMap<>();
	private final Map<Integer, Integer> colWidth = new HashMap<>();
	private int maxCol = -1;

	// ── 서식 ──
	private CellStyle styleText;
	private CellStyle styleHeader;
	private CellStyle styleTitle;
	private final Map<Integer, CellStyle> styleNumber = new HashMap<>();

	public HtmlTableXlsxWriter() {
		wb = new SXSSFWorkbook(WINDOW_ROWS);
		wb.setCompressTempFiles(true);
		sheet = wb.createSheet("Sheet1");
	}

	// ───────────────────────── 글자 입력 ─────────────────────────

	public void feed(char[] buf, int off, int len) {
		for (int i = off; i < off + len; i++) {
			feed(buf[i]);
		}
	}

	private void feed(char c) {
		switch (mode) {
		case TEXT:
			if (c == '<') {
				mode = Mode.TAG;
				tagBuf.setLength(0);
			} else if (inCell) {
				cellBuf.append(c);
			}
			break;
		case TAG:
			if (c == '>' && !(tagBuf.length() >= 3 && tagBuf.charAt(0) == '!' && tagBuf.charAt(1) == '-'
					&& tagBuf.charAt(2) == '-' && !endsWithDashes())) {
				mode = Mode.TEXT;
				handleTag(tagBuf.toString());
			} else {
				tagBuf.append(c);
				if (tagBuf.length() > 100000) { // 비정상적으로 긴 태그: 버리고 계속
					tagBuf.setLength(0);
					mode = Mode.TEXT;
				}
			}
			break;
		case SKIP_RAW:
			rawSkipTail.append(Character.toLowerCase(c));
			if (rawSkipTail.length() > skipUntil.length()) {
				rawSkipTail.deleteCharAt(0);
			}
			if (c == '>' && rawSkipTail.toString().equals(skipUntil)) {
				mode = Mode.TEXT;
			}
			break;
		default:
			break;
		}
	}

	private boolean endsWithDashes() {
		int n = tagBuf.length();
		return n >= 5 && tagBuf.charAt(n - 1) == '-' && tagBuf.charAt(n - 2) == '-';
	}

	private void handleTag(String raw) {
		if (raw.isEmpty() || raw.charAt(0) == '!' || raw.charAt(0) == '?') {
			return; // 주석, doctype, xml 선언
		}
		boolean closing = raw.charAt(0) == '/';
		String body = closing ? raw.substring(1) : raw;
		int nameEnd = 0;
		while (nameEnd < body.length() && !Character.isWhitespace(body.charAt(nameEnd))
				&& body.charAt(nameEnd) != '/' ) {
			nameEnd++;
		}
		String name = body.substring(0, nameEnd).toLowerCase(Locale.ROOT);
		String attrs = body.substring(nameEnd);

		if (!closing && (name.equals("style") || name.equals("script"))) {
			mode = Mode.SKIP_RAW;
			skipUntil = "</" + name + ">";
			rawSkipTail.setLength(0);
			return;
		}
		switch (name) {
		case "tr":
			if (closing) {
				endRow();
			} else {
				startRow();
			}
			break;
		case "td":
		case "th":
			if (closing) {
				endCell();
			} else {
				startCell(name.equals("th"), attrs);
			}
			break;
		case "br":
			if (inCell) {
				cellBuf.append(BR_MARK);
			}
			break;
		case "table":
			if (closing) {
				endCell();
				endRow();
			}
			break;
		default:
			break;
		}
	}

	// ───────────────────────── 표 만들기 ─────────────────────────

	private void startRow() {
		endCell();
		endRow();
		rowIdx++;
		rowOpen = true;
		colIdx = 0;
		row = null;
		// 지나간 행의 병합 기록 정리
		Iterator<Integer> it = occupied.keySet().iterator();
		while (it.hasNext()) {
			if (it.next() < rowIdx) {
				it.remove();
			} else {
				break;
			}
		}
	}

	private void endRow() {
		if (!rowOpen) {
			return;
		}
		endCell();
		rowOpen = false;
	}

	private void startCell(boolean header, String attrs) {
		endCell();
		if (!rowOpen) {
			startRow();
		}
		inCell = true;
		cellHeader = header;
		cellColspan = 1;
		cellRowspan = 1;
		cellText = false;
		cellTitle = false;
		cellBuf.setLength(0);
		Matcher m = ATTR.matcher(attrs);
		while (m.find()) {
			String key = m.group(1).toLowerCase(Locale.ROOT);
			String val = m.group(3) != null ? m.group(3) : m.group(4) != null ? m.group(4) : m.group(5);
			if (val == null) {
				continue;
			}
			switch (key) {
			case "colspan":
				cellColspan = clampSpan(val);
				break;
			case "rowspan":
				cellRowspan = clampSpan(val);
				break;
			case "style":
				String st = val.toLowerCase(Locale.ROOT).replace(" ", "");
				if (st.contains("mso-number-format") && st.contains("@")) {
					cellText = true; // 엑셀에서 글자로 두라고 지정한 칸
				}
				break;
			case "class":
				if ((" " + val.toLowerCase(Locale.ROOT) + " ").contains(" title ")) {
					cellTitle = true;
				}
				break;
			default:
				break;
			}
		}
	}

	private static int clampSpan(String v) {
		try {
			int n = Integer.parseInt(v.trim());
			return Math.max(1, Math.min(n, 1000));
		} catch (NumberFormatException e) {
			return 1;
		}
	}

	private boolean isOccupied(int r, int c) {
		BitSet b = occupied.get(r);
		return b != null && b.get(c);
	}

	private void endCell() {
		if (!inCell) {
			return;
		}
		inCell = false;
		while (isOccupied(rowIdx, colIdx)) {
			colIdx++;
		}
		int col = colIdx;
		String text = cleanText(cellBuf);
		cellBuf.setLength(0);

		if (row == null) {
			row = sheet.createRow(rowIdx);
		}
		Cell cell = row.createCell(col);
		if (!text.isEmpty()) {
			Matcher num = NUMBER.matcher(text);
			if (!cellHeader && !cellText && !cellTitle && num.matches()) {
				int decimals = num.group(3) == null ? 0 : num.group(3).length();
				cell.setCellValue(Double.parseDouble(text));
				cell.setCellStyle(numberStyle(decimals));
			} else {
				cell.setCellValue(text);
				cell.setCellStyle(cellTitle ? titleStyle() : cellHeader ? headerStyle() : textStyle());
			}
		} else {
			cell.setCellStyle(cellTitle ? titleStyle() : cellHeader ? headerStyle() : textStyle());
		}

		if (cellColspan > 1 || cellRowspan > 1) {
			int lastRow = rowIdx + cellRowspan - 1;
			int lastCol = col + cellColspan - 1;
			sheet.addMergedRegionUnsafe(new CellRangeAddress(rowIdx, lastRow, col, lastCol));
			for (int r = rowIdx + 1; r <= lastRow; r++) {
				BitSet b = occupied.get(r);
				if (b == null) {
					b = new BitSet();
					occupied.put(r, b);
				}
				b.set(col, lastCol + 1);
			}
		} else if (rowIdx < WIDTH_SAMPLE_ROWS) {
			int w = displayWidth(text);
			Integer cur = colWidth.get(col);
			if (cur == null || w > cur) {
				colWidth.put(col, w);
			}
		}
		maxCol = Math.max(maxCol, col + cellColspan - 1);
		colIdx = col + cellColspan;
	}

	private static String cleanText(StringBuilder sb) {
		if (sb.length() == 0) {
			return "";
		}
		String s = sb.toString();
		if (s.indexOf('&') >= 0) {
			s = Parser.unescapeEntities(s, false);
		}
		s = WS.matcher(s).replaceAll(" ");
		if (s.indexOf(BR_MARK) >= 0) {
			StringBuilder out = new StringBuilder();
			for (String line : s.split(String.valueOf(BR_MARK), -1)) {
				if (out.length() > 0) {
					out.append('\n');
				}
				out.append(line.trim());
			}
			return out.toString().trim();
		}
		return s.trim();
	}

	private static int displayWidth(String s) {
		int w = 0;
		int lineW = 0;
		for (int i = 0; i < s.length(); i++) {
			char c = s.charAt(i);
			if (c == '\n') {
				w = Math.max(w, lineW);
				lineW = 0;
				continue;
			}
			lineW += c > 0x2E80 ? 2 : 1; // 한글 등은 두 칸
		}
		return Math.max(w, lineW);
	}

	// ───────────────────────── 서식 ─────────────────────────

	private CellStyle baseStyle() {
		CellStyle s = wb.createCellStyle();
		s.setBorderTop(BorderStyle.THIN);
		s.setBorderBottom(BorderStyle.THIN);
		s.setBorderLeft(BorderStyle.THIN);
		s.setBorderRight(BorderStyle.THIN);
		s.setVerticalAlignment(VerticalAlignment.CENTER);
		return s;
	}

	private CellStyle textStyle() {
		if (styleText == null) {
			styleText = baseStyle();
			styleText.setAlignment(HorizontalAlignment.CENTER);
			styleText.setWrapText(true);
		}
		return styleText;
	}

	private CellStyle headerStyle() {
		if (styleHeader == null) {
			styleHeader = baseStyle();
			styleHeader.setAlignment(HorizontalAlignment.CENTER);
			styleHeader.setFillForegroundColor(IndexedColors.LIGHT_GREEN.getIndex());
			styleHeader.setFillPattern(FillPatternType.SOLID_FOREGROUND);
			styleHeader.setWrapText(true);
			Font f = wb.createFont();
			f.setBold(true);
			styleHeader.setFont(f);
		}
		return styleHeader;
	}

	private CellStyle titleStyle() {
		if (styleTitle == null) {
			styleTitle = wb.createCellStyle();
			styleTitle.setAlignment(HorizontalAlignment.CENTER);
			styleTitle.setVerticalAlignment(VerticalAlignment.CENTER);
			Font f = wb.createFont();
			f.setBold(true);
			f.setFontHeightInPoints((short) 16);
			styleTitle.setFont(f);
		}
		return styleTitle;
	}

	private CellStyle numberStyle(int decimals) {
		CellStyle s = styleNumber.get(decimals);
		if (s == null) {
			s = baseStyle();
			s.setAlignment(HorizontalAlignment.RIGHT);
			if (decimals > 0) {
				StringBuilder fmt = new StringBuilder("0.");
				for (int i = 0; i < decimals; i++) {
					fmt.append('0');
				}
				s.setDataFormat(wb.createDataFormat().getFormat(fmt.toString()));
			}
			styleNumber.put(decimals, s);
		}
		return s;
	}

	// ───────────────────────── 마무리 ─────────────────────────

	/** 남은 칸·행을 닫고 열 너비를 맞춘 뒤 .xlsx 를 쓴다 */
	public void writeTo(OutputStream out) throws IOException {
		endCell();
		endRow();
		for (int c = 0; c <= maxCol; c++) {
			Integer w = colWidth.get(c);
			int chars = Math.min(Math.max(w == null ? 4 : w, 4) + 2, MAX_COL_CHARS);
			sheet.setColumnWidth(c, chars * 256);
		}
		wb.write(out);
	}

	/** 임시 파일 정리 */
	public void discard() {
		try {
			wb.dispose();
			wb.close();
		} catch (IOException ignore) {
			// 임시 파일 정리 실패는 무시
		}
	}
}
