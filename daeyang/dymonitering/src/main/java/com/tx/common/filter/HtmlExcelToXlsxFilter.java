package com.tx.common.filter;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Pattern;

import javax.servlet.Filter;
import javax.servlet.FilterChain;
import javax.servlet.FilterConfig;
import javax.servlet.ServletException;
import javax.servlet.ServletOutputStream;
import javax.servlet.ServletRequest;
import javax.servlet.ServletResponse;
import javax.servlet.WriteListener;
import javax.servlet.http.HttpServletResponse;
import javax.servlet.http.HttpServletResponseWrapper;

import org.apache.log4j.Logger;

/**
 * 2026-12-02: 엑셀 다운로드를 진짜 .xlsx 파일로 바꿔 주는 필터.
 *
 * <p>이 사이트의 엑셀 버튼(*_excel.jsp 30여 개)은 HTML 표를 만들어 놓고 Content-Type 만
 * application/vnd.ms-excel, 파일 이름만 .xls 로 내려보낸다. 그래서 Excel 이 열 때
 * "파일 형식과 확장명이 일치하지 않습니다" 경고를 띄운다.</p>
 *
 * <p>이 필터는 응답의 Content-Type 이 application/vnd.ms-excel 로 정해지는 순간부터
 * JSP 가 쓰는 HTML 을 받아 {@link HtmlTableXlsxWriter} 로 표 칸을 바로 .xlsx 로 옮겨 쓰고
 * (HTML 전체를 메모리에 모으지 않음), 파일 이름의 .xls 를 .xlsx 로 바꾼다.
 * 엑셀이 아닌 응답은 손대지 않고 그대로 통과시킨다.</p>
 */
public class HtmlExcelToXlsxFilter implements Filter {

	private static final Logger log = Logger.getLogger(HtmlExcelToXlsxFilter.class);

	static final String XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

	@Override
	public void init(FilterConfig filterConfig) throws ServletException {
	}

	@Override
	public void destroy() {
	}

	@Override
	public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
			throws IOException, ServletException {
		if (!(response instanceof HttpServletResponse)) {
			chain.doFilter(request, response);
			return;
		}
		XlsxResponseWrapper wrapper = new XlsxResponseWrapper((HttpServletResponse) response);
		boolean ok = false;
		try {
			chain.doFilter(request, wrapper);
			ok = true;
		} finally {
			if (ok) {
				wrapper.finish();
			} else {
				wrapper.abort();
			}
		}
	}

	/** 엑셀 응답일 때만 본문을 가로채는 응답 래퍼 */
	static class XlsxResponseWrapper extends HttpServletResponseWrapper {

		private static final Pattern XLS_EXT = Pattern.compile("(?i)\\.xls(?=$|[\";\\s])");

		private boolean excelMode = false;
		private HtmlTableXlsxWriter sink;
		private PrintWriter writer;
		private ByteArrayOutputStream rawBytes;
		private ServletOutputStream byteStream;

		XlsxResponseWrapper(HttpServletResponse response) {
			super(response);
		}

		private static boolean isHtmlExcelType(String type) {
			return type != null && type.trim().toLowerCase(Locale.ROOT).startsWith("application/vnd.ms-excel");
		}

		@Override
		public void setContentType(String type) {
			if (!excelMode && isHtmlExcelType(type) && !isCommitted() && writer == null && byteStream == null) {
				excelMode = true;
				super.setContentType(XLSX_TYPE);
				return;
			}
			if (excelMode) {
				return; // 엑셀로 정해진 뒤엔 형식을 바꾸지 않음
			}
			super.setContentType(type);
		}

		@Override
		public void setHeader(String name, String value) {
			if ("Content-Type".equalsIgnoreCase(name)) {
				setContentType(value);
				return;
			}
			super.setHeader(name, fixDisposition(name, value));
		}

		@Override
		public void addHeader(String name, String value) {
			if ("Content-Type".equalsIgnoreCase(name)) {
				setContentType(value);
				return;
			}
			super.addHeader(name, fixDisposition(name, value));
		}

		private String fixDisposition(String name, String value) {
			if (excelMode && value != null && "Content-Disposition".equalsIgnoreCase(name)) {
				return XLS_EXT.matcher(value).replaceAll(".xlsx");
			}
			return value;
		}

		@Override
		public void setContentLength(int len) {
			if (!excelMode) {
				super.setContentLength(len);
			}
		}

		@Override
		public void setContentLengthLong(long len) {
			if (!excelMode) {
				super.setContentLengthLong(len);
			}
		}

		private HtmlTableXlsxWriter sink() {
			if (sink == null) {
				sink = new HtmlTableXlsxWriter();
			}
			return sink;
		}

		@Override
		public PrintWriter getWriter() throws IOException {
			if (!excelMode) {
				return super.getWriter();
			}
			if (byteStream != null) {
				throw new IllegalStateException("getOutputStream() has already been called");
			}
			if (writer == null) {
				writer = new PrintWriter(new Writer() {
					@Override
					public void write(char[] cbuf, int off, int len) {
						sink().feed(cbuf, off, len);
					}

					@Override
					public void flush() {
					}

					@Override
					public void close() {
					}
				});
			}
			return writer;
		}

		@Override
		public ServletOutputStream getOutputStream() throws IOException {
			if (!excelMode) {
				return super.getOutputStream();
			}
			if (writer != null) {
				throw new IllegalStateException("getWriter() has already been called");
			}
			if (byteStream == null) {
				rawBytes = new ByteArrayOutputStream();
				byteStream = new ServletOutputStream() {
					@Override
					public void write(int b) {
						rawBytes.write(b);
					}

					@Override
					public void write(byte[] b, int off, int len) {
						rawBytes.write(b, off, len);
					}

					@Override
					public boolean isReady() {
						return true;
					}

					@Override
					public void setWriteListener(WriteListener listener) {
					}
				};
			}
			return byteStream;
		}

		@Override
		public void flushBuffer() throws IOException {
			if (!excelMode) {
				super.flushBuffer();
			}
		}

		@Override
		public void resetBuffer() {
			super.resetBuffer();
			if (sink != null) {
				sink.discard();
				sink = null;
			}
			if (rawBytes != null) {
				rawBytes.reset();
			}
		}

		@Override
		public void reset() {
			super.reset();
			if (sink != null) {
				sink.discard();
				sink = null;
			}
			excelMode = false;
			writer = null;
			rawBytes = null;
			byteStream = null;
		}

		/** 정상 종료: 모은 표를 .xlsx 로 실제 응답에 쓴다 */
		void finish() throws IOException {
			if (!excelMode) {
				return;
			}
			HttpServletResponse res = (HttpServletResponse) getResponse();
			if (rawBytes != null) {
				byte[] bytes = rawBytes.toByteArray();
				if (!looksLikeHtml(bytes)) {
					// HTML 이 아닌 진짜 바이너리 엑셀이면 손대지 않고 원래 형식 그대로 보냄
					res.setContentType("application/vnd.ms-excel");
					OutputStream out = res.getOutputStream();
					out.write(bytes);
					out.flush();
					return;
				}
				char[] chars = new String(bytes, StandardCharsets.UTF_8).toCharArray();
				sink().feed(chars, 0, chars.length);
			}
			HtmlTableXlsxWriter s = sink();
			try {
				OutputStream out = res.getOutputStream();
				s.writeTo(out);
				out.flush();
			} catch (IOException | RuntimeException e) {
				log.error("[엑셀 xlsx 변환] 실패", e);
				throw e;
			} finally {
				s.discard();
			}
		}

		/** 오류로 끝난 경우: 임시 파일만 정리 */
		void abort() {
			if (sink != null) {
				sink.discard();
			}
		}

		private static boolean looksLikeHtml(byte[] b) {
			for (int i = 0; i < b.length && i < 512; i++) {
				int c = b[i] & 0xff;
				if (c == 0xEF || c == 0xBB || c == 0xBF || c == ' ' || c == '\t' || c == '\r' || c == '\n') {
					continue; // UTF-8 BOM·공백 건너뜀
				}
				return c == '<';
			}
			return false;
		}
	}
}
