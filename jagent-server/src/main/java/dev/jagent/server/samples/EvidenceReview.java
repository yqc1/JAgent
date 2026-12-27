package dev.jagent.server.samples;

import dev.jagent.team.review.ReviewFlow;
import dev.jagent.team.review.ReviewFlow.*;
import java.util.List;
import java.util.function.BooleanSupplier;

/** Two fixed synthetic documents. Use current, authorized source versions in a real application. */
public final class EvidenceReview {
    public static final String CLAIM = "BX-1043";
    public static final String PRESET = "evidence-review";
    public static final String TRIP = "P-204 · 青岚交付";
    public static final String EVENT = "P-317 · 云帆培训";

    public static ReviewFlow create(BooleanSupplier submitted) {
        return ReviewFlow.forRecord(PRESET, "成都差旅复核", "travel", CLAIM)
                .closedWhen(b -> submitted.getAsBoolean())
                .check(new Check("itinerary", "行程核对", "查询出差申请上的预算项目和原文。", "read_application",
                        b -> "CX-308@1", version -> new Fact("CX-308", "出差申请", TRIP,
                                "成都季度培训，差旅预算归属青岚交付（P-204）。")))
                .check(new Check("expense", "费用复核", "核对培训通知里的费用项目和原文。", "read_notice",
                        b -> "PX-076@1", version -> new Fact("PX-076", "培训通知", EVENT,
                                "本期培训由云帆培训项目（P-317）组织，住宿费用据实报销。")))
                .whenValuesDisagree("project", "出差申请和培训通知指向不同的项目，这笔住宿费应归到哪个项目？")
                .summarize("synthesis", "财务汇总", "对照两份凭证，按负责人的决定整理复核意见。",
                        (facts, project) -> new Proposal("凭证归属不同，按你确认的项目填写。报销金额保持 ¥1,260.00。",
                                List.of(new Change("project", "归属项目", "", project))));
    }
}
