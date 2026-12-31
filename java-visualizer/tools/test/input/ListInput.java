import unit4.collectionsLib.*;
import static unit4.collectionsLib.Helpers.*;
import java.util.*;

// קלט בלולאה (דיווח של מורה, 12/2026): אחרי כל קלט ממשיכים שורה אחר שורה — רואים את החוליה שנוצרת, החיבור והקידום
public class ListInput {

    public static Node<Integer> creatList () {
        Scanner in = new Scanner (System.in);
        System.out.println("הכנס מספר");
        int val = in.nextInt();
        Node<Integer> lst = new Node<Integer>(val);
        Node<Integer> curr = lst;

        System.out.println("הכנס מספר");
        val = in.nextInt();
        while (val!=999) {
                Node<Integer> tmp = new Node<Integer> (val);
                curr.setNext(tmp);
                curr=curr.getNext();
                System.out.println("הכנס מספר");
                val = in.nextInt();
        }
        return lst;
    }

    public static void main(String[] args) {
        Node<Integer> lst = creatList();
        System.out.println(lst);
    }
}
