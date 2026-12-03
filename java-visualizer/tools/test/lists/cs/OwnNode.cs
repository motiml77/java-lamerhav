// רשימה מקושרת שהתלמיד כתב בעצמו (ולא Node של הספרייה): ההרצה הוויזואלית מציירת את כל השרשרת — כמו ב-Java (lists/OwnNode.java)
using System;
class MyNode { public int Val; public MyNode Next; public MyNode(int v, MyNode n) { Val = v; Next = n; } }
class Pupil { public string Name; public int Grade; public Pupil(string n, int g) { Name = n; Grade = g; } }
class PNode { public Pupil Value { get; set; } public PNode Next { get; set; } public PNode(Pupil v, PNode n) { Value = v; Next = n; } }
class MyList { public MyNode Head; public void AddFirst(int v) { Head = new MyNode(v, Head); } }
class Program {
    static void Main() {
        MyNode lst = new MyNode(1, new MyNode(2, new MyNode(3, null)));
        MyNode p = lst;
        while (p.Next != null) p = p.Next;
        p.Next = new MyNode(4, null);
        PNode q = new PNode(new Pupil("Dana", 90), new PNode(new Pupil("Avi", 85), null));
        MyList ml = new MyList();
        ml.AddFirst(8); ml.AddFirst(7);
        Console.WriteLine(q.Next.Value.Name);
    }
}
