<%@ page language="java" contentType="application/vnd.ms-excel;charset=UTF-8" pageEncoding="UTF-8"%> 
<%@ page import="java.net.URLEncoder,com.tx.common.dto.Common" %>
<%@ include file="/WEB-INF/jsp/taglib/taglib.jspf"%>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta http-equiv=Content-Type content="text/html; charset=UTF-8"> 
<%


String now = (String)request.getAttribute("now");
String ob = (String)request.getAttribute("DPP_NAME");

String fileName = now +" "+ ob + " 발전 통계.xls";

String header = request.getHeader("User-Agent");
   if (header.contains("Trident")) {
   	header = "MSIE";
   } else if(header.contains("Chrome")) {
   	header = "Chrome";
   } else if(header.contains("Opera")) {
   	header = "Opera";
   }else{
   	header = "Firefox"; 
   }

if (header.contains("MSIE")) {
       String docName = URLEncoder.encode(fileName,"UTF-8").replaceAll("\\+", "%20"); 
       response.setHeader("Content-Disposition", "attachment; filename=" + docName + ";");
} else if (header.contains("Firefox")) {
       String docName = new String(fileName.getBytes("UTF-8"), "ISO-8859-1");
       response.setHeader("Content-Disposition", "attachment; filename=\"" + docName + "\"");
} else if (header.contains("Opera")) {
       String docName = new String(fileName.getBytes("UTF-8"), "ISO-8859-1");
       response.setHeader("Content-Disposition", "attachment; filename=\"" + docName + "\"");
} else if (header.contains("Chrome")) {
       String docName = new String(fileName.getBytes("UTF-8"), "ISO-8859-1");
       response.setHeader("Content-Disposition", "attachment; filename=\"" + docName + "\"");
}

response.setHeader("Content-Description", "JSP Generated Data");


%>

<style>
#dt_basic {
	border:3pt solid #000;
	border-bottom:3pt solid #000;
	border-right:3pt solid #000;
	border-left:3pt solid #000;
}

.thsize{
	border: 1px solid #000;
	font-family:돋움;
	font-size:11pt;
	font-weight:bold;
}
.tdNum, .tdName, .xl24, .tdsize, .tdsizeSlim, .tdsize2, .tdsizetext{
	border-top: 0.5pt dotted #000;
	border-bottom: 0.5pt dotted #000;
	border-right: 1pt solid #000;
	border-left: 1pt solid #000;
	font-family:돋움;
	font-size:9pt;
	font-weight:bold;
    mso-pattern:auto none; 
    white-space:normal;
}
.tdsizeSlim{
	border-right: 0.5pt solid #000;
	border-left: 0.5pt solid #000;
}
.tdsize2{
	border-left: 0.5pt solid #000;
}

.tdNum, .tdName, .xl24, .tdsizetext{
	text-align:center;
	mso-number-format: "@";
}

.tdsizeSlim, .tdsize2, .tdsize{
 	mso-number-format:"\#\,\#\#0\ "; 
    text-align:right; 
}

.title{
    background-color : #c6e0b4;
    font-size: 22px;
    font-weight: bold;
    border: 3pt solid black;
    height: 37.5pt;
    font-family: 맑은 고딕;
}
.background{
	 background-color : #c6e0b4;
	 mso-height-source:userset;
	 height:37.5pt;
	 font-size:50pt;
	 font-weight:bold;
}
.background2{
 	background-color : #e2efda;
}
.Subdate{
    height: 18.75pt;
    text-align: right;
    height: 30pt;
}
.xl24   {mso-number-format:"\@";}   
br      {mso-data-placement:same-cell;}   
.plus {
	color : #2278e2;
}
.foot {
	background-color:#8c8b94; 
	color:#ffffff;
	font-weight: bold;
	border:1px solid #ddd;
	border-top:1px solid #000;
	mso-number-format:"\#\,\#\#0\ "; 
    text-align:right; 
    mso-pattern:auto none; 
    white-space:normal;
}

</style>
</head>
<body>

<c:set var="colspan" value="5"/>


<table>
	<thead>
		<tr></tr>
		<tr class="background">
			<th colspan="${colspan}" class="title">${searchBeginDate} ~  ${searchEndDate}  ${DPP_NAME}  발전소 발전 통계</th>
		</tr>
		<tr></tr>
	</thead>
</table>		

<table id="dt_basic">
	<thead>
		<tr class="background2">
		 <c:choose>
         	<c:when test="${DaliyType eq '1' }">
			 <th>일시</th>
             <th>발전소명</th>
             <th>이름</th>
             <th>발전량(kWh)</th>
             <th>누적발전량(kWh)</th>
             <th>발전시간(h)</th>
             <th>현재 출력(W)</th>
             <th>Vpv1</th>
             <th>Ipv1</th>
             <th>Vpv2</th>
             <th>Ipv2</th>
             <th>Vpv3</th>
             <th>Ipv3</th>
             <th>Vpv4</th>
             <th>Ipv4</th>
             <th>Vpv5</th>
             <th>Ipv5</th>
             <th>Vpv6</th>
             <th>Ipv6</th>
             <th>Vpv7</th>
             <th>Ipv7</th>
             <th>Vpv8</th>
             <th>Ipv8</th>
             <th>Vpv9</th>
             <th>Ipv9</th>
             <th>Vpv10</th>
             <th>Ipv10</th>
             <th>Vpv11</th>
             <th>Ipv11</th>
             <th>Vpv12</th>
             <th>Ipv12</th>
             <th>Vpv13</th>
             <th>Ipv13</th>
             <th>Vpv14</th>
             <th>Ipv14</th>
             <th>Vpv15</th>
             <th>Ipv15</th>
             <th>Vpv16</th>
             <th>Ipv16</th>
             <th>Vpv17</th>
             <th>Ipv17</th>
             <th>Vpv18</th>
             <th>Ipv18</th>
             <th>Vpv19</th>
             <th>Ipv19</th>
             <th>Vpv20</th>
             <th>Ipv20</th>
             <th>Vpv21</th>
             <th>Ipv21</th>
             <th>Vpv22</th>
             <th>Ipv22</th>
             <th>Vpv23</th>
             <th>Ipv23</th>
             <th>Vpv24</th>
             <th>Ipv24</th>
             <th>Istr1</th>
             <th>Istr2</th>
             <th>Istr3</th>
             <th>Istr4</th>
             <th>Istr5</th>
             <th>Istr6</th>
             <th>Istr7</th>
             <th>Istr8</th>
             <th>Istr9</th>
             <th>Istr10</th>
             <th>Istr11</th>
             <th>Istr12</th>
             <th>Istr13</th>
             <th>Istr14</th>
             <th>Istr15</th>
             <th>Istr16</th>
             <th>Istr17</th>
             <th>Istr18</th>
             <th>Istr19</th>
             <th>Istr20</th>
             <th>Istr21</th>
             <th>Istr22</th>
             <th>Istr23</th>
             <th>Istr24</th>
             <th>Istr25</th>
             <th>Istr26</th>
             <th>Istr27</th>
             <th>Istr28</th>
             <th>Istr29</th>
             <th>Istr30</th>
             <th>Ppv1</th>
             <th>Ppv2</th>
             <th>Ppv3</th>
             <th>Ppv4</th>
             <th>Ppv5</th>
             <th>Ppv6</th>
             <th>Ppv7</th>
             <th>Ppv8</th>
             <th>Ppv9</th>
             <th>Ppv10</th>
             <th>Ppv11</th>
             <th>Ppv12</th>
             <th>V_AB</th>
             <th>V_BC</th>
             <th>V_CA</th>
             <th>V_AN</th>
             <th>V_BN</th>
             <th>V_CN</th>
             <th>I_A</th>
             <th>I_B</th>
             <th>I_C</th>
             <th>온도</th>
             <th>Fa</th>
             <th>Fb</th>
             <th>Fc</th>
             <th>Freq</th>
             <th>Temp2</th>
             <th>DSP_Err</th>
             <th>DSP_Alm</th>
             <th>SDSP_Err</th>
             <th>SDSP_Alm</th>
             <th>PV_Flt</th>
             <th>T_Flt</th>
             <th>T_Hour</th>
             <th>Safety</th>
             <th>Mode</th>
             <th>Phase</th>
             <th>Cap</th>
             <th>V_Rated</th>
             </c:when>
             <c:otherwise>
             <th>일시</th>
             <th>이름</th>
             <th>발전량(kWh)</th>
             <th>누적발전량(kWh)</th>
             </c:otherwise>
         </c:choose>
		</tr>
	</thead>
	<tbody>
		<c:forEach items="${result }" var="result">
			<c:choose>
	         	<c:when test="${DaliyType eq '1' }">
	         	<tr>
	              <td class="tdName">${result.Conn_date }</td>
	              <td class="tdName">${ob.DPP_NAME }</td>
	              <td class="tdName">${result.DI_NAME }</td>
	              <td class="tdName">${result.Daily_Generation }</td>
	              <td class="tdName">${result.Cumulative_Generation }</td>
	              <td class="tdName" style="mso-number-format:'0\.00';"><fmt:formatNumber value="${result.Daily_Generation/(ob.DPP_VOLUM/ob.DPP_INVER_COUNT)}" pattern="0.00"/></td>
	              <td class="tdName"><fmt:formatNumber value="${result.Active_Power}" pattern="0.00"/></td>
	              <td class="tdName">${result.Vpv1}</td>
	              <td class="tdName">${result.Ipv1}</td>
	              <td class="tdName">${result.Vpv2}</td>
	              <td class="tdName">${result.Ipv2}</td>
	              <td class="tdName">${result.Vpv3}</td>
	              <td class="tdName">${result.Ipv3}</td>
	              <td class="tdName">${result.Vpv4}</td>
	              <td class="tdName">${result.Ipv4}</td>
	              <td class="tdName">${result.Vpv5}</td>
	              <td class="tdName">${result.Ipv5}</td>
	              <td class="tdName">${result.Vpv6}</td>
	              <td class="tdName">${result.Ipv6}</td>
	              <td class="tdName">${result.Vpv7}</td>
	              <td class="tdName">${result.Ipv7}</td>
	              <td class="tdName">${result.Vpv8}</td>
	              <td class="tdName">${result.Ipv8}</td>
	              <td class="tdName">${result.Vpv9}</td>
	              <td class="tdName">${result.Ipv9}</td>
	              <td class="tdName">${result.Vpv10}</td>
	              <td class="tdName">${result.Ipv10}</td>
	              <td class="tdName">${result.Vpv11}</td>
	              <td class="tdName">${result.Ipv11}</td>
	              <td class="tdName">${result.Vpv12}</td>
	              <td class="tdName">${result.Ipv12}</td>
	              <td class="tdName">${result.Vpv13}</td>
	              <td class="tdName">${result.Ipv13}</td>
	              <td class="tdName">${result.Vpv14}</td>
	              <td class="tdName">${result.Ipv14}</td>
	              <td class="tdName">${result.Vpv15}</td>
	              <td class="tdName">${result.Ipv15}</td>
	              <td class="tdName">${result.Vpv16}</td>
	              <td class="tdName">${result.Ipv16}</td>
	              <td class="tdName">${result.Vpv17}</td>
	              <td class="tdName">${result.Ipv17}</td>
	              <td class="tdName">${result.Vpv18}</td>
	              <td class="tdName">${result.Ipv18}</td>
	              <td class="tdName">${result.Vpv19}</td>
	              <td class="tdName">${result.Ipv19}</td>
	              <td class="tdName">${result.Vpv20}</td>
	              <td class="tdName">${result.Ipv20}</td>
	              <td class="tdName">${result.Vpv21}</td>
	              <td class="tdName">${result.Ipv21}</td>
	              <td class="tdName">${result.Vpv22}</td>
	              <td class="tdName">${result.Ipv22}</td>
	              <td class="tdName">${result.Vpv23}</td>
	              <td class="tdName">${result.Ipv23}</td>
	              <td class="tdName">${result.Vpv24}</td>
	              <td class="tdName">${result.Ipv24}</td>
	              <td class="tdName">${result.Istr1}</td>
	              <td class="tdName">${result.Istr2}</td>
	              <td class="tdName">${result.Istr3}</td>
	              <td class="tdName">${result.Istr4}</td>
	              <td class="tdName">${result.Istr5}</td>
	              <td class="tdName">${result.Istr6}</td>
	              <td class="tdName">${result.Istr7}</td>
	              <td class="tdName">${result.Istr8}</td>
	              <td class="tdName">${result.Istr9}</td>
	              <td class="tdName">${result.Istr10}</td>
	              <td class="tdName">${result.Istr11}</td>
	              <td class="tdName">${result.Istr12}</td>
	              <td class="tdName">${result.Istr13}</td>
	              <td class="tdName">${result.Istr14}</td>
	              <td class="tdName">${result.Istr15}</td>
	              <td class="tdName">${result.Istr16}</td>
	              <td class="tdName">${result.Istr17}</td>
	              <td class="tdName">${result.Istr18}</td>
	              <td class="tdName">${result.Istr19}</td>
	              <td class="tdName">${result.Istr20}</td>
	              <td class="tdName">${result.Istr21}</td>
	              <td class="tdName">${result.Istr22}</td>
	              <td class="tdName">${result.Istr23}</td>
	              <td class="tdName">${result.Istr24}</td>
	              <td class="tdName">${result.Istr25}</td>
	              <td class="tdName">${result.Istr26}</td>
	              <td class="tdName">${result.Istr27}</td>
	              <td class="tdName">${result.Istr28}</td>
	              <td class="tdName">${result.Istr29}</td>
	              <td class="tdName">${result.Istr30}</td>
	              <td class="tdName">${result.Ppv1}</td>
	              <td class="tdName">${result.Ppv2}</td>
	              <td class="tdName">${result.Ppv3}</td>
	              <td class="tdName">${result.Ppv4}</td>
	              <td class="tdName">${result.Ppv5}</td>
	              <td class="tdName">${result.Ppv6}</td>
	              <td class="tdName">${result.Ppv7}</td>
	              <td class="tdName">${result.Ppv8}</td>
	              <td class="tdName">${result.Ppv9}</td>
	              <td class="tdName">${result.Ppv10}</td>
	              <td class="tdName">${result.Ppv11}</td>
	              <td class="tdName">${result.Ppv12}</td>
	              <td class="tdName">${result.voltage_of_phase_A_to_B}</td>
	              <td class="tdName">${result.voltage_of_phase_B_to_C}</td>
	              <td class="tdName">${result.voltage_of_phase_C_to_A}</td>
	              <td class="tdName">${result.Phase_voltage_of_phase_A}</td>
	              <td class="tdName">${result.Phase_voltage_of_phase_B}</td>
	              <td class="tdName">${result.Phase_voltage_of_phase_C}</td>
	              <td class="tdName">${result.Current_of_phase_A}</td>
	              <td class="tdName">${result.Current_of_phase_B}</td>
	              <td class="tdName">${result.Current_of_phase_C}</td>
	              <td class="tdName">${result.Internal_temperature}</td>
	              <td class="tdName">${result.Frequency_of_phase_A}</td>
	              <td class="tdName">${result.Frequency_of_phase_B}</td>
	              <td class="tdName">${result.Frequency_of_phase_C}</td>
	              <td class="tdName">${result.Grid_Frequency}</td>
	              <td class="tdName">${result.Cabinet_Temperature_2}</td>
	              <td class="tdName">${result.DSP_Error_Code}</td>
	              <td class="tdName">${result.DSP_Alarm_Code}</td>
	              <td class="tdName">${result.Slave_DSP_ErrorCode}</td>
	              <td class="tdName">${result.Slave_DSP_AlarmCode}</td>
	              <td class="tdName">${result.PV_String_Fault_Bit}</td>
	              <td class="tdName">${result.Temperature_Fault_Bit}</td>
	              <td class="tdName">${result.Total_Generation_Hour}</td>
	              <td class="tdName">${result.Safety_Code}</td>
	              <td class="tdName">${result.Work_Mode}</td>
	              <td class="tdName">${result.Phase}</td>
	              <td class="tdName">${result.PowerCapacity}</td>
	              <td class="tdName">${result.RatedLineVoltage}</td>
	            </tr>
	         	</c:when>
	         	<%-- <c:when test="${excelType eq '2'}">
	         	<tr>
	         	  <td class="tdName">${result.ddtt }</td>
	              <td class="tdName">${result.DPP_NAME }</td>
	              <td class="tdName"><fmt:formatNumber value="${result.sdata }" pattern="0.00"/></td>
	              <td class="tdName"><fmt:formatNumber value="${result.DDM_CUL_DATA }" pattern="0.00"/></td>
	            </tr>
	         	</c:when> --%>
	         	<c:otherwise>
	         	<tr>
	         	  <td class="tdName">${result.ddtt }</td>
	              <td class="tdName">${ob.DPP_NAME }</td>
	              <td class="tdName" style="mso-number-format:'0\.00';">${result.sdata }</td>
	              <td class="tdName" style="mso-number-format:'0\.00';">${result.DDM_CUL_DATA }</td>
	            </tr>
	         	</c:otherwise>
	         </c:choose>
		</c:forEach>
	</tbody>
</table>
