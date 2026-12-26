package com.murmwick;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
/** Record OpenAI web search events and deduplicate source links. */
final class SearchMetadata {
 static void responses(JsonNode item,ObjectNode details){
  if(!item.path("type").asText().equals("web_search_call"))return;details.put("webSearchUsed",true);
  for(JsonNode source:item.path("action").path("sources")){String url=source.path("url").asText(),title=source.path("title").asText();if(!(url.startsWith("https://")||url.startsWith("http://")))continue;boolean seen=false;for(JsonNode old:details.path("webCitations"))if(old.path("url").asText().equals(url))seen=true;if(!seen&&details.withArray("webCitations").size()<50)details.withArray("webCitations").addObject().put("url",url).put("title",title).put("end_index",-1);}
 }
}
