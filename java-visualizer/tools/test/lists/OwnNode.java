// רשימה מקושרת שהתלמיד כתב בעצמו (ולא Node של הספרייה): ההרצה הוויזואלית מציירת את כל השרשרת — לא רק את החוליה שמשתנה מצביע עליה
class MyNode { int val; MyNode next; MyNode(int v, MyNode n) { val = v; next = n; } }
class Pupil { String name; int grade; Pupil(String n, int g) { name = n; grade = g; } }
class PNode { private Pupil value; private PNode next;
    PNode(Pupil v, PNode n) { value = v; next = n; }
    Pupil getValue() { return value; } PNode getNext() { return next; } }
class MyList { MyNode head; void addFirst(int v) { head = new MyNode(v, head); } }
class DNode { int v; DNode prev, next; DNode(int v) { this.v = v; } }
public class OwnNode {
    public static void main(String[] args) {
        MyNode lst = new MyNode(1, new MyNode(2, new MyNode(3, null)));
        MyNode p = lst;
        while (p.next != null) p = p.next;
        p.next = new MyNode(4, null);
        PNode q = new PNode(new Pupil("Dana", 90), new PNode(new Pupil("Avi", 85), null));
        MyList ml = new MyList();
        ml.addFirst(8); ml.addFirst(7);
        DNode d = new DNode(1); d.next = new DNode(2); d.next.prev = d;
        System.out.println(q.getNext().getValue().name);
    }
}
