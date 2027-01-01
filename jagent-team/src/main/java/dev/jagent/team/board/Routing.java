package dev.jagent.team.board;

import java.util.*;

/** Peer capabilities are bilateral. A new assignee never inherits a predecessor's inbox. */
final class Routing {
    private Routing() {}

    static boolean connects(Board b, String a, String z) {
        if (a.equals(z)) return false;
        var left = b.address(a);
        var right = b.address(z);
        return left.revision() == 0 || right.revision() == 0
                || (b.task(a).openTo(z) && b.task(z).openTo(a));
    }

    static void post(Board b, String from, String to, String kind, String text, String quote, String file) {
        var sender = b.address(from);
        var audience = new ArrayList<Board.Address>();
        if ("all".equals(to)) {
            if (!"broadcast".equals(kind) || sender.revision() > 0 && !b.task(from).spec.channel().equals("team")) {
                throw new IllegalArgumentException("仅开放团队通信的成员可以广播");
            }
            for (var a : List.of("me", "atlas")) if (!a.equals(from)) audience.add(b.address(a));
            for (var t : b.tasks) if (!t.id.equals(from) && t.spec.channel().equals("team")) audience.add(b.address(t.id));
        } else {
            if ("broadcast".equals(kind) || !connects(b, from, to)) throw new IllegalArgumentException("通信范围不允许");
            audience.add(b.address(to));
        }
        if (quote != null) {
            var source = b.message(quote);
            if (!visible(source, sender) || !audience.stream().allMatch(a -> visible(source, a))) {
                throw new IllegalArgumentException("引用内容对当前收件人不可见");
            }
            if (kind.equals("reply")) {
                if (!source.from().equals(b.address(to))) throw new IllegalArgumentException("回复对象已变化");
                // A returned or superseded file can leave the same worker assigned.
                // Do not acknowledge a reply that its live mailbox would drop.
                if ("me".equals(from) && source.from().revision() > 0 && !"question".equals(source.kind())
                        && !b.liveInbox(to).contains(source)) {
                    throw new IllegalStateException("引用的消息或交付已失效，请核对后另发消息");
                }
                if (source.kind().equals("question")) {
                    if (!source.audience().contains(sender)) throw new IllegalArgumentException("仅被提问者可以回答");
                    if (b.messages.stream().anyMatch(m -> quote.equals(m.quote()) && "reply".equals(m.kind()))) {
                        throw new IllegalStateException("问题已答复");
                    }
                    if (quote.equals(b.data.get("question"))) throw new IllegalStateException("请使用在途决定操作");
                    if (source.from().revision() > 0) {
                        var pending = b.task(to).pendingQuestion;
                        if (pending == null || !quote.equals(pending.id())) throw new IllegalStateException("本次提问已失效");
                    }
                }
            }
        } else if (kind.equals("reply")) throw new IllegalArgumentException("请选择要回复的消息");
        if (file != null) {
            var item = b.file(file);
            var owner = item.by().id();
            if (!b.address(owner).equals(item.by()) || !Objects.equals(b.task(owner).output, file)) {
                throw new IllegalArgumentException("交付物已失效");
            }
            if (sender.revision() > 0 && !sender.equals(item.by())
                    && b.inbox(from).stream().noneMatch(m -> file.equals(m.file()))) {
                throw new IllegalArgumentException("无权转发该文件");
            }
            for (var address : audience) {
                if (!address.equals(item.by()) && !connects(b, owner, address.id())) {
                    throw new IllegalArgumentException("文件超出授权范围");
                }
            }
        } else if ("delivery".equals(kind)) throw new IllegalArgumentException("交付需要文件");
        b.messages.add(new Board.Post("M-" + (b.messages.size() + 1), System.currentTimeMillis(), sender, to,
                List.copyOf(audience), kind, Assignment.text(text, 8000), quote, file));
    }

    private static boolean visible(Board.Post m, Board.Address a) {
        return a.revision() == 0 && "me".equals(a.id()) || a.equals(m.from()) || m.audience().contains(a);
    }
}
