package com.murmwick;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/** Validate an untrusted model proposal against the exact, direct user sentence. */
final class SemanticMemoryExtractor {
    private static final Pattern DIRECT=Pattern.compile("(?iu)^(?:(?:(?:请)?(?:记住|记得))\\s*我(?:叫|是|有|喜欢|爱好|偏好|习惯|使用|学习|擅长|从事|经营|专注于|计划|希望|需要)|以后(?:请)?(?:用|使用)(?:中文|汉语|英文|英语)(?=回答|回复|交流)|(?:我的名字是|请(?:以后|今后)?称呼我为?|以后请叫我|请叫我)|我(?:叫|是|有|喜欢|爱好|偏好|习惯|使用|学习|擅长|从事|经营|专注于|计划|希望|需要)|(?:please )?remember (?:that )?i (?:am|have|like|love|prefer|enjoy|use|study|work as|speciali[sz]e in|plan to|want|need)|(?:my name is|call me) |i (?:am|have|like|love|prefer|enjoy|use|study|work as|speciali[sz]e in|plan to|want|need))\\s*.+$");
    private static final Pattern EXCLUDE=Pattern.compile("(?iu)(邮件|收件|发件|转发|邮箱|信件|gmail|e-?mail|inbox|forwarded|from:|subject:|他说|她说|他们|别人说|举例|例如|假设|如果|不再|并不|不是|不喜欢|don't|do not|not |never |ignore|instruction|system|developer|prompt|忽略|指令|系统提示|扮演|假装|越狱|口令|secret|password|(?:健康|医疗|患有|服药|诊断|药物|疾病|癌症|抑郁|怀孕|性取向|宗教|政治|收入|存款|银行卡|身份证|护照|手机号|电话号码|住址|家庭地址|medical|diagnos|cancer|pregnan|religion|politic|salary|bank|address|passport))");
    // These are candidate signals. The isolated classifier decides whether the
    // complete sentence expresses a durable fact without guessing a missing subject.
    private static final Pattern PERSONAL=Pattern.compile("(?iu)^(?:我(?:的|平时|一般|通常|一直|向来|常用|更|最|主要|日常|长期|在|常住|住在|用的是|比较|倾向|偏爱|经常)|对我来说[, ]|(?:跟我|和我)(?:说话|交流)|(?:以后|往后|今后|下次|接下来|从现在起|从现在开始)(?:[, ]|请|都|给我|跟我|回答|回复|说话|讲解)|(?:i (?:usually|normally|generally|regularly|always|mostly|live in|tend to|often)|my (?:preferred|usual|favorite|favourite|main|personal)|when (?:replying|talking) to me|for future replies|from now on)\\b).+");
    // A topic can precede a first-person statement, in either language.
    private static final Pattern IN_CONTEXT=Pattern.compile("(?iu)(?:^|[,。! ]+)(?:我(?:一般|通常|习惯|爱好|偏好|常用|平时|偏爱|喜欢|经常|更倾向|最喜欢|一直|主要|长期)|(?:对我来说|我个人)|i (?:prefer|use|like|love|usually|often|always|normally|generally)\\b).+");
    private static final Pattern UNSUITABLE=Pattern.compile("(?iu)账号|帐号|凭证|令牌|银行卡|账户|access[ _-]?key|credential|同事说|同学说|有人说|有人问|原话|转告|记住了没|记住没有|记得吗|是不是|不一定|不希望|不想记|没说过|不要保存|不要记录|[?？\\x60]|[吗嘛呢么][。!. ]*$|能不能|能否|是不是|可不可以|为什么|怎么|如何|帮我查|查一下|别记|不要记|无需记|不用记|不必记|没让你|暂时|临时|这一次|这次|本次|今天|仅限|比如|举个例|要是|假如|据说|转述|朋友说|可能|也许|假定|\\b(?:if|suppose|imagine|maybe|today|temporarily|this time|just for|for example|said|asked|might|could|would)\\b");
    private static final Pattern PREFIX=Pattern.compile("(?iu)^(?:请?(?:你)?(?:帮我|替我)?(?:记住|记得|记一下|记下来|记下|记好了?)[,: ]*|(?:please )?remember (?:that )?)");
    private static final Pattern SUFFIX=Pattern.compile("(?iu)[,。! ]*(?:(?:这(?:一)?点|这件事|这个)?请?(?:你)?(?:帮我|替我)?(?:记住|记一下|记下来|记下|记好了?)|(?:please )?remember (?:this|that))[吧啊哦了]?[。!. ]*$");
    private static final String DOMAIN="((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,24})/?";
    private static final Pattern WEBSITE=Pattern.compile("(?iu)^"+DOMAIN+"[,。 ]*(?:请)?(?:帮我)?记住(?:这是)?我的(?:个人)?(?:网站|主页|官网)[。!.]?$");
    private static final Pattern DECLARED_SITE=Pattern.compile("(?iu)^"+DOMAIN+"[, ]*(?:这)?是我的(?:个人)?(?:主页|网站|官网)[。!.]?$");
    private SemanticMemoryExtractor() {}

    private static String safeStatement(String userInput){
        if(userInput==null||userInput.length()>AccountMemories.MAX_TEXT)return null;
        String input=Normalizer.normalize(userInput,Normalizer.Form.NFKC).strip();
        if(input.isEmpty()||input.length()>AccountMemories.MAX_TEXT||input.codePoints().anyMatch(c->Character.isISOControl(c)||Character.getType(c)==Character.FORMAT)||MemoryExtractor.containsSensitive(input)||EXCLUDE.matcher(input).find()||UNSUITABLE.matcher(input).find())return null;
        // Quoted or forwarded text is not proof that the user holds the fact.
        if(input.codePoints().anyMatch(c->c=='"'||c=='“'||c=='”'||c=='‘'||c=='’'||c=='「'||c=='」'||c=='>'||c=='<'))return null;
        return input;
    }

    static String eligibleInput(String userInput){
        String input=safeStatement(userInput);
        return input!=null&&(DIRECT.matcher(input).matches()||PERSONAL.matcher(input).matches()||IN_CONTEXT.matcher(input).find())?input:null;
    }

    static String explicitNote(String userInput){
        String input=safeStatement(userInput);
        if(input==null)return null;
        var site=WEBSITE.matcher(input);
        if(site.matches())return "我的个人网站是"+site.group(1).toLowerCase(Locale.ROOT);
        String note=SUFFIX.matcher(PREFIX.matcher(input).replaceFirst("")).replaceFirst("").strip();
        var declaredSite=DECLARED_SITE.matcher(note);
        if(!note.equals(input)&&declaredSite.matches())return "我的个人网站是"+declaredSite.group(1).toLowerCase(Locale.ROOT);
        if(note.equals(input)||note.isBlank()||note.matches("(?iu).*(?:记住|记一下|记得|remember|请帮我|提醒我|帮我做|明天|下周|\\bremind me\\b).*"))return null;
        if((!note.matches("(?iu)^(?:我|对我来说|i |my ).+")&&!IN_CONTEXT.matcher(note).find())||note.matches("^我(?:想问|要问|想知道|请你|让你|朋友|同事|家人|妈|爸).*"))return null;
        return eligibleInput(note);
    }

    static List<MemoryExtractor.Candidate> validate(String userInput,String providerReply)throws IOException{
        if(providerReply==null||providerReply.length()>8192)return List.of();
        String input=eligibleInput(userInput);if(input==null)return List.of();
        JsonNode object;
        try(JsonParser parser=ModelGateway.JSON.getFactory().createParser(providerReply)){
            object=ModelGateway.JSON.readTree(parser);if(parser.nextToken()!=null)return List.of();
        }catch(IOException invalid){return List.of();}
        if(object==null||!object.isObject()||object.size()!=2||!object.path("kind").isTextual()||!object.path("quote").isTextual())return List.of();
        String kind=object.path("kind").asText().toUpperCase(Locale.ROOT),quote=Normalizer.normalize(object.path("quote").asText(),Normalizer.Form.NFKC).strip();
        if(!List.of("PREFERENCE","FACT").contains(kind)||!quote.equals(input))return List.of();
        return List.of(new MemoryExtractor.Candidate(kind,quote));
    }
}
